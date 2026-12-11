# Project Context (server reference)

The `project-context` module lists Markdown documents in a repo's default-branch clone, stores which
documents are attached to an agent or a skill, and supplies the attached documents to review runs.
For the cross-module picture see [../../docs/project-context.md](../../docs/project-context.md).

## Layers

| Ring | File | Role |
|---|---|---|
| Domain | `src/modules/project-context/domain.ts` | Pure rules: globs, document type, path validation, collection order, token budget |
| Application | `src/modules/project-context/service.ts` | `ProjectContextService` use cases |
| Infrastructure | `src/modules/project-context/repository.ts` | Drizzle queries for the attachment tables |
| Infrastructure | `src/adapters/documents/index.ts` | `DocumentSource` port and `FsDocumentSource` |
| HTTP | `src/modules/project-context/routes.ts` | Routes with Zod schemas |
| Composition | `src/modules/project-context/module.ts` | One service per `Container` |

`src/modules/project-context/index.ts` is the public API for other modules: `projectContextForReview`,
`projectContextLogLine` and the `ProjectContextRunPort` type. The `reviews` module imports only from it.

## Endpoints

| Route | Response | Errors |
|---|---|---|
| `GET /repos/:id/context` | `ContextDocumentList`: `files`, `truncated`, `globs` | 404 unknown repo, 409 `clone_not_ready` |
| `GET /repos/:id/context/file?path=` | `ContextDocument` (a listed document with `content`) | 400 invalid path or `document_too_large`, 404 not listed, 409 |
| `GET /context/usage?path=` | `ContextUsage`: `{ path, agents }` | 400 invalid path |
| `GET /agents/:id/context` | `ContextAttachments`: `{ paths }` in saved order | 404 |
| `PUT /agents/:id/context` | `ContextAttachments`, body `SaveContextAttachments` | 400, 404 |
| `GET /skills/:id/context` | `ContextAttachments` | 404 |
| `PUT /skills/:id/context` | `ContextAttachments`, body `SaveContextAttachments` | 400, 404 |

`SaveContextAttachments` is `{ paths, repo_id? }`. A save replaces the whole ordered list. Duplicate
paths keep their first position. Zod checks only shape and length (`paths` at most 1000 entries of at
most 1024 characters, `path` query 1 to 1024 characters). Path rules are domain errors, so they
return 400 rather than 422.

## Which files are documents

- The default glob is `**/{specs,docs,insights}/**/*.md` (`DEFAULT_CONTEXT_GLOBS`). Set
  `PROJECT_CONTEXT_GLOBS` (comma-separated) to replace it. Unset or empty falls back to the default.
- `compileGlob` supports `**`, `*`, `?` and `{a,b}`. Dot-folders match. A path with a `.git` segment never matches.
- `documentType` returns the closest `specs`, `docs` or `insights` folder in the path, and `docs` when none.
- `FsDocumentSource.list` skips `.git`, does not follow symlinked directories, and drops files whose
  real path resolves outside the clone. It sorts by path and stops at `CONTEXT_MAX_DOCS` (1000) documents;
  one more match sets `truncated`.
- A file over `CONTEXT_MAX_DOC_BYTES` (102,400) is listed with `too_large: true` and `tokens: null`.
  It cannot be read, previewed, attached by a save that carries `repo_id`, or injected.
- Token counts come from the container tokenizer and are cached by real path, mtime and size.

## Path validation

`validateDocPath` rejects, with `invalid_document_path` (400): an empty path, a NUL byte, an absolute
path (leading `/` or `\`, or a drive letter), a `..` segment, and a path that does not end in `.md`.
For reads, the use case also requires the path to resolve inside the clone (`resolvesInside`).
`readDocument` answers 404 for a path that passes validation but is not in the listing.

When a save includes `repo_id` and that repo has a ready clone, every path must stay inside the clone
and must not be a listed `too_large` document (`document_too_large`, 400). Paths the repo does not
contain are accepted, so an attachment can outlive a deleted file. Without `repo_id`, or while the
clone is not ready, only the syntax rules apply.

"Ready clone" means `repos.clone_path` is set and the directory exists. Otherwise the list and read
routes fail with `clone_not_ready`, mapped to 409 in `STATUS_BY_CODE` (`src/platform/errors.ts`).

## Storage

Two link tables (migration `0015`, defined in `src/db/schema/project-context.ts`):
`agent_context_docs(agent_id, path, position)` and `skill_context_docs(skill_id, path, position)`.
Each has a primary key on the owner and path, an index on `path`, a `position >= 0` check, and
cascades on owner delete. Only paths are stored; text is read from the clone when needed. Neither
`agents` nor `skills` gains a column, so saving attachments never writes `agent_versions` or
skill versions. A save deletes and re-inserts the set in one transaction that locks the owner row.
See [ADR 0001](adr/0001-attachments-in-link-tables.md).

`GET /context/usage` counts distinct agents in the workspace that attach the path directly or through
a linked skill that is enabled. The agent's own `enabled` flag is ignored.

## Run injection

`ProjectContextService.forRun` builds the context for one review run:

1. For source `ci` it returns nothing. The executor passes `local`.
2. Paths are the agent's own, then each enabled linked skill's in link order (`collectAttachedPaths`).
   A duplicate keeps its first position. A disabled skill contributes nothing.
3. Each path is read from the repo's `clone_path` working tree, never from the PR ref. An invalid,
   unreadable, missing or over-100 KB path is recorded as `missing`.
4. `selectWithinBudget` applies `CONTEXT_RUN_TOKEN_BUDGET` (20,000 tokens). A document costs its
   wrapped block plus a separator, and the heading is paid once. The first readable document that
   would pass the budget, and every readable one after it, is `cut`.
5. `renderProjectContext` (reviewer-core) renders the section; `specsTokens` is its token count, or
   null when nothing is injected.

In `ReviewRunExecutor.loadProjectContext` a failure other than a cancel logs an `info` line in the
Live Log and the review continues without context. Cancellation is checked before each read. The
log records counts and tokens only (`projectContextLogLine`), never document text or paths.

The run trace gains `specs_read` (injected paths in order), `project_context` (one
`ProjectContextEntry` per collected path with `tokens` and `status` of `read`, `missing` or `cut`) and
`prompt_assembly.specs_tokens`. `prompt_assembly.specs` holds the full section sent, heading included.
The trace is saved before the run is marked complete.

## Configuration

| Var | Default | Effect |
|---|---|---|
| `PROJECT_CONTEXT_GLOBS` | unset | Comma-separated globs that decide which files are listed; read into `projectContextGlobs` |
