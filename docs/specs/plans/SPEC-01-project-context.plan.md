## Development Plan — SPEC-01 Project Context
Spec: `docs/specs/SPEC-01-project-context.md` · Branch `feat/spec-01-project-context` @ `cdf2ecf` · Modules: contracts, reviewer-core, server, client, e2e
**Goal:** Find Markdown documents in a repo's default-branch clone, let users attach them, in order, to agents and skills (paths only), inject them into local review prompts under `## Project context` within a 20,000-token budget, and show the result in a Project Context page, the editors' Context tabs and the run trace.
**Scope:** In: AC-1…AC-56 · Out: editing or uploading, coverage and chunking, attachment versioning, Conformance Report, CI-runner context, new MCP tools (architecture and security review are done by separate agents)

### AC coverage
| AC | Steps | Verify | Tests (Test plan) |
|---|---|---|---|
| AC-1, AC-5, AC-7, AC-8, AC-10, AC-11 | S1, S5 | integration | `server/test/project-context.it.test.ts` |
| AC-2, AC-3 | S4 | unit | `server/test/project-context-domain.test.ts` |
| AC-4 | S4, S5 | unit | `project-context-domain.test.ts`, `server/test/project-context-service.test.ts` |
| AC-6, AC-9 | S4, S5 | integration | `project-context-domain.test.ts`, `server/test/documents-adapter.test.ts`, `project-context.it.test.ts` |
| AC-12–AC-19, AC-55, AC-56 | S7, S8 | unit | `ProjectContextView.test.tsx` |
| AC-20 | S8, S12 | e2e | flow `12-project-context` |
| AC-21–AC-24, AC-54 | S3, S5 | integration | `project-context.it.test.ts` |
| AC-25, AC-27–AC-35 | S7, S9 | unit | `ContextAttachList.test.tsx`, `helpers.test.ts`, `AgentContextTab.test.tsx` |
| AC-26, AC-36 | S10 | unit | `SkillContextTab.test.tsx` |
| AC-37, AC-38, AC-45 | S4, S6 | unit | `project-context-domain.test.ts`, `project-context-service.test.ts` |
| AC-39, AC-41, AC-42, AC-46–AC-48 | S4, S6 | integration | `server/test/project-context-run.it.test.ts` (+ budget unit in domain test) |
| AC-40, AC-43, AC-44 | S2, S6 | unit | `reviewer-core/test/prompt.test.ts`, `reviewer-core/test/run.test.ts` |
| AC-49–AC-52 | S11 | unit | `TraceBody.test.tsx` |
| AC-53 | S12 | manual | manual check script in S12 |

### Context used
- INSIGHTS `server/INSIGHTS.md` "terminal status must be written after its trace" → S6 builds the project-context trace fields before `saveRunTrace`, which already runs before `completeAgentRun` (`run-executor.ts:348`).
- INSIGHTS `server/INSIGHTS.md` "`*.it` tests without a secrets mock can make real paid calls" and "Hold a run with a gated LLM mock" → the S6 `.it` test passes `secrets: new MockSecretsProvider({})` and an injected mock LLM.
- INSIGHTS `server/INSIGHTS.md` "POST without payload is `null`" → PUT bodies are required objects; none are optional.
- INSIGHTS `server/INSIGHTS.md` "`skills_used` exists only when skills were injected" → new trace fields are `nullish` and readers treat a missing value as `[]`.
- INSIGHTS `client/INSIGHTS.md` "runtime imports from `@devdigest/shared` break `next dev`" and "contract limits mirrored with `typeof`" → the client mirrors `MAX_DOCS`, `RUN_TOKEN_BUDGET` and the doc types as local constants typed against the contract.
- INSIGHTS `client/INSIGHTS.md` "mock hooks by alias" → tests use `vi.mock("@/lib/hooks/project-context")`.
- INSIGHTS root "Duplicated contracts drift": `contracts/platform.ts` is byte-identical in both copies; `contracts/trace.ts` differs only in comments (checked with `diff`).
- INSIGHTS `e2e/INSIGHTS.md` "`wait --text` before clicking" → used in flow 12.
- INSIGHTS root "plan-verifier and `.it`": run `verify.mjs server --full --it` and check the skipped count is 0.
- Earlier implementation and leftovers: no earlier page. `git log -S "context/reindex"` shows only the squashed snapshot `587c46a`, and `e07efea` touched no context code. Leftovers to reuse or replace:
  - `SpecFile` (`platform.ts:265`);
  - `useContextFiles` / `useReindexContext` (`client/src/lib/hooks/core.ts:122-137`), which call endpoints that do not exist and have no consumers;
  - `client/messages/en/context.json`;
  - `activeKeyFor` "context" (`client/src/components/app-shell/helpers.ts:21`);
  - the unused reviewer-core `specs` slot (`reviewer-core/src/prompt.ts:137-158`).
- No CI-runner code path exists in `server/src` (grep for `'ci'` hits only contracts and `platform/trace-builder.ts`, which has no importers). AC-45 is a guard on `source` in the collection use case.

### Constraints
- New server module `src/modules/project-context/`:
  - `domain.ts` (Domain): pure, may import reviewer-core pure functions;
  - `ports.ts` and `service.ts` (Application);
  - `repository.ts` (Infrastructure);
  - `routes.ts` (HTTP), with params, querystring, body and response Zod schemas;
  - `module.ts` (Composition);
  - `index.ts` (public API for `reviews`).
- New adapter `src/adapters/documents/index.ts` (Infrastructure). Its port `DocumentSource` sits next to it, like `Tokenizer` (`adapters/tokenizer/index.ts:14`). The service may only `import type` it. A fake goes into `adapters/mocks.ts`. The adapter must not import modules.
- `reviews/run-executor.ts` gets the new port through `project-context/index.ts` only (rule `onion-cross-module-via-index`). It is baselined, so add no new `container.*` use beyond the injected port.
- Path validation returns **400**. Zod schema failures return 422 (`validation_error`), so path rules live in the domain and throw `AppError('invalid_document_path', …)` (default status 400). Zod only checks `string` and length.
- New tables are generated with `cd server && pnpm db:generate` and never hand-edited. Only new tables are added, so the add+drop prompt cannot occur.
- Contracts: identical edits in `server/src/vendor/shared/contracts/{platform,trace}.ts` and the client copies.
- Client:
  - thin `page.tsx`, view under `_components/`;
  - components shared by `/agents` and `/skills` go to `src/components/project-context/`;
  - data only through `src/lib/hooks/project-context.ts`, with a key factory;
  - strings in `messages/en/*.json`;
  - UI from `@devdigest/ui` only (`Markdown`, `Tabs`, `Checkbox`, `EmptyState`, `ErrorState`, `Skeleton`, `Badge`);
  - `import type` only from `@devdigest/shared`.

### Skill map
| Step | Files | Skills the implementer must load |
|---|---|---|
| S1 | `{server,client}/src/vendor/shared/contracts/{platform,trace}.ts` | zod, onion-architecture (server copy), frontend-ui-architecture (client copy) |
| S2 | `reviewer-core/src/prompt.ts`, `reviewer-core/src/review/run.ts`, `reviewer-core/src/index.ts` | typescript-expert |
| S3 | `server/src/db/schema/project-context.ts`, `server/src/db/schema.ts`, `server/src/db/migrations/*.sql` (generated) | postgresql-table-design, drizzle-orm-patterns, onion-architecture |
| S4 | `server/src/modules/project-context/domain.ts`, `server/src/adapters/documents/index.ts`, `server/src/adapters/mocks.ts`, `server/src/platform/config.ts` | onion-architecture; fastify-best-practices (platform/config.ts) |
| S5 | `project-context/{ports,service,repository,module,index,routes}.ts`, `server/src/modules/index.ts`, `server/src/platform/errors.ts` | onion-architecture, drizzle-orm-patterns (repository.ts), fastify-best-practices (routes.ts, platform/errors.ts), zod (routes.ts imports zod) |
| S6 | `server/src/modules/reviews/run-executor.ts`, `server/src/modules/reviews/service.ts`, `project-context/{service,index}.ts` | onion-architecture |
| S7 | `client/src/lib/hooks/project-context.ts`, `client/src/lib/hooks/core.ts`, `client/src/lib/types.ts` | frontend-ui-architecture, react-best-practices |
| S8 | `client/src/app/repos/[repoId]/context/**`, `client/src/vendor/ui/nav.ts`, `client/src/components/project-context/DocPreview/**`, `client/messages/en/context.json` | frontend-ui-architecture, react-best-practices, next-best-practices (app/**), react-testing-library (tests) |
| S9 | `client/src/components/project-context/ContextAttachList/**`, `client/src/app/agents/[id]/_components/AgentEditor/{constants.ts,AgentEditor.tsx,_components/ContextTab/**}`, `client/messages/en/agents.json` | frontend-ui-architecture, react-best-practices, next-best-practices (app/**), react-testing-library |
| S10 | `client/src/app/skills/_components/SkillsListView/_components/SkillEditorModal/{SkillEditorModal.tsx,_components/SkillContextTab/**}`, `client/messages/en/skills.json` | frontend-ui-architecture, react-best-practices, next-best-practices, react-testing-library |
| S11 | `client/src/components/runs/RunTraceDrawer/{RunTraceDrawer.tsx,_components/TraceBody/**}`, `client/src/app/repos/[repoId]/pulls/[number]/page.tsx`, `…/StatsTab/_components/RunHistoryTable/RunHistoryTable.tsx`, `client/messages/en/runs.json` | frontend-ui-architecture, react-best-practices, next-best-practices (app/**), react-testing-library |
| S12 | `e2e/specs/12-project-context.flow.json` | none |

### Steps
**S1 [contracts] Project-context contracts in both copies** · Depends on: —
- Files: modify `server/src/vendor/shared/contracts/platform.ts`, `client/src/vendor/shared/contracts/platform.ts`, `server/src/vendor/shared/contracts/trace.ts`, `client/src/vendor/shared/contracts/trace.ts`
- Covers: AC-1, AC-5, AC-7, AC-47
- Change in `platform.ts`:
  - add `ContextDocType = z.enum(['specs','docs','insights'])`;
  - `SpecFile` gains `type: ContextDocType`, `tokens: z.number().int().nullable()` (null when too large), `too_large: z.boolean()`; keep `size` and `content` nullish;
  - add `ContextDocumentList = { files: SpecFile[], truncated: boolean, globs: string[] }`;
  - add `ContextDocument = SpecFile.extend({ content: z.string() })`;
  - add `ContextAttachments = { paths: z.array(z.string().max(1024)).max(1000) }`;
  - add `SaveContextAttachments = ContextAttachments.extend({ repo_id: z.string().uuid().nullish() })`;
  - add `ContextUsage = { path: string, agents: int }`;
  - add `ContextPathQuery = { path: z.string().min(1).max(1024) }`;
  - add exported limits `CONTEXT_MAX_DOC_BYTES = 102_400`, `CONTEXT_MAX_DOCS = 1000`, `CONTEXT_RUN_TOKEN_BUDGET = 20_000`.

  Change in `trace.ts`:
  - add `ProjectContextEntry = { path, tokens: int, status: z.enum(['read','missing','cut']) }`;
  - `RunTrace.project_context: z.array(ProjectContextEntry).nullish()`;
  - `PromptAssembly.specs_tokens: z.number().int().nullish()`.

  Every type comes from `z.infer`.
- Acceptance: `diff` of each server/client pair shows only the existing comment lines in `trace.ts`; both packages typecheck.
- Anchors: `server/src/vendor/shared/contracts/platform.ts:265` — `SpecFile` to extend · `server/src/vendor/shared/contracts/trace.ts:50` — `PromptAssembly` (`skills_tokens` pattern) · `server/src/vendor/shared/contracts/trace.ts:157` — `RunTrace` (`specs_read`)
- Verify: `node .claude/agents/scripts/verify.mjs server --related server/src/vendor/shared/contracts/platform.ts server/src/vendor/shared/contracts/trace.ts` and the same for `client`; `diff server/src/vendor/shared/contracts/platform.ts client/src/vendor/shared/contracts/platform.ts`

**S2 [reviewer-core] Path-labelled project-context section** · Depends on: S1
- Files: modify `reviewer-core/src/prompt.ts`, `reviewer-core/src/review/run.ts`, `reviewer-core/src/index.ts`, `reviewer-core/test/prompt.test.ts`, `reviewer-core/test/run.test.ts`
- Covers: AC-40, AC-43, AC-44
- Change:
  - `PromptParts.specs` and `ReviewInput.specs` become `ProjectContextDoc[]` (`{ path: string; text: string }`).
  - Export pure `projectContextBlock(doc)` = `wrapUntrusted(escapeLabel(path), text)`. `escapeLabel` escapes `& " < >`.
  - Export pure `renderProjectContext(docs): string | undefined` = `## Project context\n` + blocks joined with a blank line; undefined when empty.
  - `assemblePrompt` pushes that string, and `assembly.specs` holds the same full string, heading included (AC-48).
  - No other slot changes.
- Acceptance:
  - the user message holds the docs in order, each `source="<path>"`;
  - a path containing `"` cannot break the attribute;
  - `</untrusted>` in a doc is neutralised;
  - no docs produce no section, equal to passing `[]`;
  - the stub LLM gets the same number of calls with or without specs.
- Anchors: `reviewer-core/src/prompt.ts:47` — `wrapUntrusted` · `reviewer-core/src/prompt.ts:137` — `specsBlock` built with `spec-${i}` labels (replace) · `reviewer-core/src/prompt.ts:158` — section push · `reviewer-core/src/prompt.ts:177` — `assembly.specs` · `reviewer-core/src/review/run.ts:61` — `specs?: string[]` and `:152` pass-through
- Verify: `node .claude/agents/scripts/verify.mjs reviewer-core --related reviewer-core/src/prompt.ts reviewer-core/src/review/run.ts`

**S3 [server] Attachment tables + migration** · Depends on: S1
- Files: create `server/src/db/schema/project-context.ts` (Infrastructure, db) · modify `server/src/db/schema.ts` · generated `server/src/db/migrations/*.sql`
- Covers: AC-21, AC-22
- Change:
  - `agent_context_docs(agent_id uuid FK→agents ON DELETE CASCADE, path text NOT NULL, position integer NOT NULL, PK(agent_id, path))`, index on `(path)` for the usage count;
  - `skill_context_docs(skill_id …→skills, path, position, PK(skill_id, path))`, index on `(path)`;
  - `CHECK (position >= 0)`;
  - re-export the file from the barrel and add both tables to the `schema` object;
  - run `cd server && pnpm db:generate`.

  No column is added to `agents` or `skills`, so version snapshots cannot include attachments (D11).
- Acceptance: exactly one new `.sql` creates both tables; `pnpm db:migrate` applies cleanly.
- Anchors: `server/src/db/schema.ts:14` — barrel `export *` list · `server/src/db/schema.ts:47` — `schema` object to extend · `server/src/db/schema/agents.ts:49` — `agent_skills` composite-PK pattern to copy
- Verify: `node .claude/agents/scripts/verify.mjs server --related server/src/db/schema/project-context.ts server/src/db/schema.ts`; `cd server && pnpm db:generate` (expect "No schema changes" on a rerun)

**S4 [server] Domain rules + filesystem document adapter** · Depends on: S2, S3
- Files: create `server/src/modules/project-context/domain.ts` (Domain), `server/src/adapters/documents/index.ts` (Infrastructure: `DocumentSource` port + `FsDocumentSource`), `server/test/project-context-domain.test.ts`, `server/test/documents-adapter.test.ts` · modify `server/src/adapters/mocks.ts`, `server/src/platform/config.ts`
- Covers: AC-2, AC-3, AC-4, AC-5, AC-9, AC-37, AC-38, AC-41, AC-42, AC-45
- Change in `domain.ts` (pure):
  - `DEFAULT_CONTEXT_GLOBS = ['**/{specs,docs,insights}/**/*.md']`;
  - `compileGlob(glob)` supports `**`, `*` and `{a,b}`, and matches dot-segments;
  - `documentType(rel)` returns the matching folder closest to the file;
  - `validateDocPath(rel)` rejects an absolute path, `\0`, a `..` segment or a missing `.md` suffix, with `AppError('invalid_document_path')`;
  - `collectAttachedPaths(agentPaths, skills[{enabled, paths}])` applies D6 order, drops disabled skills and keeps a duplicate at its first position;
  - `selectWithinBudget(docs, count, budget)`: the cost per doc is `count(projectContextBlock(doc))` plus the heading. The first doc that would pass the budget and every later doc become `cut`;
  - `projectContextFor(source, …)` returns nothing for `'ci'`;
  - `projectContextLogLine({read, missing, cut, tokens})`.

  Change in `FsDocumentSource`:
  - `list(root, matchers, {maxDocs, maxBytes})` walks with `readdir` and `withFileTypes`, skips `.git` and does not follow symlinked directories;
  - files are sorted by path, stopping at `maxDocs + 1` to detect truncation;
  - each file is stat'ed after a `realpath` containment check, and `too_large` is set when it exceeds `maxBytes`;
  - `read(root, rel, maxBytes)` reuses `readContainedFile`.

  Change in `config.ts`: optional `PROJECT_CONTEXT_GLOBS` (comma list) gives `projectContextGlobs`, falling back to the default.
- Acceptance: domain tests prove AC-2 (`.devdigest/specs/a.md` matches, `.git/docs/x.md` does not), AC-3 (`docs/specs/a.md` → specs), AC-37/38 order and dedup, AC-42 cut order and AC-45. The adapter test (temp dir) proves the symlink-out-of-clone refusal, `too_large` and truncation.
- Anchors: `server/src/platform/contained-read.ts:19` — `readContainedFile` to reuse · `server/src/adapters/codeindex/ripgrep.ts:142` — `walk` pattern · `server/src/adapters/tokenizer/index.ts:14` — port-next-to-adapter pattern · `server/src/platform/config.ts:28` — env schema; `:106` — config field pattern
- Verify: `node .claude/agents/scripts/verify.mjs server --related server/src/modules/project-context/domain.ts server/src/adapters/documents/index.ts server/src/platform/config.ts`

**S5 [server] Discovery, read, attachment and usage API** · Depends on: S4
- Files: create `server/src/modules/project-context/{ports.ts, service.ts, repository.ts, module.ts, index.ts, routes.ts}`, `server/test/project-context-service.test.ts`, `server/test/project-context.it.test.ts` · modify `server/src/modules/index.ts`, `server/src/platform/errors.ts`
- Covers: AC-1, AC-4, AC-5, AC-6, AC-7, AC-8, AC-9, AC-10, AC-11, AC-21, AC-22, AC-23, AC-24, AC-54
- Change, in the ports and repository:
  - Port `ProjectContextRepository`: `findRepoClone(ws, repoId)`, `get/setAgentPaths`, `get/setSkillPaths` (delete + insert in one transaction, workspace-checked via join), `agentExists`, `skillExists`, `runPaths(agentId)` (agent paths + linked skills in link order with `enabled` + paths), `countAgentsUsing(ws, path)` (distinct agents: direct, or through a linked *enabled* skill; agents' own `enabled` is ignored, D20).
  - The Drizzle repository implements it.

  Use cases in `ProjectContextService`:
  - `listDocuments` throws `AppError('clone_not_ready')` when `clone_path` is null or missing on disk.
  - It counts tokens with the injected `TokenCounter` for files that are not too large.
  - Token counts are memoised by realpath + mtime + size in a per-container instance (WeakMap, like `intent/module.ts:17`), to keep NFR-1 under 2 s.
  - `readDocument` runs validate, then membership in the list (404), then a read that rejects too-large files.
  - `saveAgentAttachments` / `saveSkillAttachments` validate every path. With a `repo_id` and a ready clone, each path must stay inside the clone (400), and a listed `too_large` path gets `AppError('document_too_large')` (400). Paths not found in the repo are allowed (D1, D8). Saving never touches `version` or `*_versions`.
  - `usage`.

  Routes:
  - `GET /repos/:id/context` → `ContextDocumentList`;
  - `GET /repos/:id/context/file?path=` → `ContextDocument`;
  - `GET /context/usage?path=` → `ContextUsage`;
  - `GET|PUT /agents/:id/context` and `GET|PUT /skills/:id/context` → `ContextAttachments`.

  `STATUS_BY_CODE` gains `clone_not_ready: 409`; `invalid_document_path` and `document_too_large` stay at 400. Register the plugin in `modules/index.ts`.
- Acceptance: the `.it` test proves AC-1/5/6/7/8/9/10/11/21–24/54, including no new `agent_versions`/`skill_versions` rows and unchanged `version`; responses pass the response schemas; `pnpm lint:arch` adds no violations.
- Anchors: `server/src/modules/blast/module.ts:9` — `make…Module` pattern · `server/src/modules/skills/routes.ts:70` — route with params+response schema · `server/src/modules/agents/repository.ts:306` — `setSkills` replace-the-set pattern (do it in a transaction) · `server/src/platform/errors.ts:47` — `STATUS_BY_CODE` · `server/src/modules/index.ts:15` — static plugin registry
- Verify: `node .claude/agents/scripts/verify.mjs server --related server/src/modules/project-context/service.ts server/src/modules/project-context/routes.ts server/src/modules/project-context/repository.ts --it`; `cd server && pnpm lint:arch`

**S6 [server] Run injection + trace** · Depends on: S5
- Files: modify `server/src/modules/reviews/run-executor.ts`, `server/src/modules/reviews/service.ts`, `server/src/modules/project-context/service.ts`, `server/src/modules/project-context/index.ts` · create `server/test/project-context-run.it.test.ts`
- Covers: AC-37, AC-38, AC-39, AC-40, AC-41, AC-42, AC-45, AC-46, AC-47, AC-48
- Change:
  - Add use case `forRun({workspaceId, agentId, clonePath, source})`. It collects paths (domain), reads each from the default-branch clone (`repos.clone_path` working tree, never the PR ref) with `maxBytes` 100 KB, and marks unreadable or too-large paths `missing`. It then applies the budget and returns `{ docs, entries, specsTokens, summary }`.
  - Export `projectContextForReview(container)` and the type `ProjectContextRunPort` via `index.ts`.
  - The executor constructor takes an optional `projectContext` port, wired in `reviews/service.ts`.
  - In `runOneAgent`, after skills, call `loadProjectContext`. Failures produce a Live Log `info` and no context. Pass `specs` only when the list is not empty.
  - The trace sets `specs_read` (injected paths, in order), `project_context` (entries) and `prompt_assembly.specs_tokens`.
  - Log `{call:'project_context', read, missing, cut, tokens}` with no text (NFR-4).
  - Check `checkCancelled` between reads.
- Acceptance: the `.it` test (mock LLM + `MockSecretsProvider({})`, temp clone) proves:
  - order and dedup across agent + skill;
  - a disabled skill is excluded;
  - a missing path is recorded and the run still finishes `done`;
  - a 25K-token pair gives `cut`;
  - `prompt_assembly.specs` equals the `## Project context` text in `user`;
  - a file changed only on a PR ref is not read.
- Anchors: `server/src/modules/reviews/run-executor.ts:59` — optional port ctor param (intent pattern) · `:206` — `loadPromptSkills` call site to follow · `:225` — `skills` spread into `reviewPullRequest` · `:324` — `prompt_assembly` (`skills_tokens` pattern) · `:341` — `specs_read: []` · `server/src/modules/reviews/service.ts:40` — executor wiring with `intentForReview`
- Verify: `node .claude/agents/scripts/verify.mjs server --related server/src/modules/reviews/run-executor.ts server/src/modules/project-context/service.ts --it`; `cd server && pnpm lint:arch`

**S7 [client] Data hooks** · Depends on: S1
- Files: create `client/src/lib/hooks/project-context.ts` · modify `client/src/lib/hooks/core.ts`, `client/src/lib/types.ts`
- Covers: AC-27, AC-28, AC-29
- Change:
  - `projectContextKeys` factory: `all`, `list(repoId)`, `doc(repoId, path)`, `usage(path)`, `agent(id)`, `skill(id)`.
  - Hooks: `useContextDocuments`, `useContextDocument`, `useContextUsage`, `useAgentContext`, `useSkillContext`.
  - `useSetAgentContext` / `useSetSkillContext` update optimistically, roll back `onError` and invalidate on settle. The last change wins.
  - Remove the dead `useContextFiles` / `useReindexContext` (no consumers; no reindex endpoint, D16).
  - Export the new types from `lib/types.ts`.
- Acceptance: the rollback restores the previous list after a mocked failure (covered by S9 tests).
- Anchors: `client/src/lib/hooks/core.ts:122` — leftover context hooks to remove · `client/src/lib/hooks/core.ts:84` — `useRefreshRepo` (reused by S8) · `client/src/lib/types.ts:30` — `SpecFile` re-export
- Verify: `node .claude/agents/scripts/verify.mjs client --related client/src/lib/hooks/project-context.ts client/src/lib/hooks/core.ts`

**S8 [client] Project Context page + sidebar entry** · Depends on: S7
- Files: create `client/src/app/repos/[repoId]/context/page.tsx`, `…/context/_components/ProjectContextView/{ProjectContextView.tsx, ProjectContextView.test.tsx, index.ts, styles.ts, helpers.ts, helpers.test.ts, _components/DocumentList/…}`, `client/src/components/project-context/DocPreview/{DocPreview.tsx, index.ts, styles.ts}` · modify `client/src/vendor/ui/nav.ts`, `client/messages/en/context.json`
- Covers: AC-12, AC-13, AC-14, AC-15, AC-16, AC-17, AC-18, AC-19, AC-20, AC-55, AC-56
- Change:
  - Thin page renders `ProjectContextView`.
  - The list shows path, type badge and tokens, and is keyboard-selectable.
  - `?path=` selects a listed doc.
  - `DocPreview` renders with `@devdigest/ui` `Markdown`.
  - States: Skeleton, `ErrorState` with retry (the clone-not-ready message comes from the API error), and an empty state "No spec files yet" with copy naming `globs` and no add button.
  - A truncated banner.
  - Resync calls `useRefreshRepo` then refetches the list.
  - "Used by N agents" is hidden when usage fails.
  - Add a nav item `{ key: "context", label: "Project Context", icon: "FileText", href: "/repos/:repoId/context" }`.
  - Rewrite the stale `context.json` copy (drop `.devdigest/specs`-only wording, reindex and edit keys).
- Acceptance: unit tests for each covered AC with a mocked hooks module.
- Anchors: `client/src/app/repos/[repoId]/conventions/page.tsx:1` — thin repo page pattern · `client/src/vendor/ui/nav.ts:21` — `NAV` groups · `client/src/components/app-shell/helpers.ts:21` — `activeKeyFor` already maps `/context` · `client/messages/en/context.json:1` — namespace to rewrite
- Verify: `node .claude/agents/scripts/verify.mjs client --related "client/src/app/repos/[repoId]/context/_components/ProjectContextView/ProjectContextView.tsx" client/src/vendor/ui/nav.ts`

**S9 [client] Shared attach list + agent Context tab** · Depends on: S8
- Files: create `client/src/components/project-context/ContextAttachList/{ContextAttachList.tsx, ContextAttachList.test.tsx, helpers.ts, helpers.test.ts, index.ts, styles.ts, _components/AttachRow/…}`, `client/src/app/agents/[id]/_components/AgentEditor/_components/ContextTab/{ContextTab.tsx, ContextTab.test.tsx, index.ts}` · modify `client/src/app/agents/[id]/_components/AgentEditor/constants.ts`, `client/src/app/agents/[id]/_components/AgentEditor/AgentEditor.tsx`, `client/messages/en/agents.json`
- Covers: AC-25, AC-27, AC-28, AC-29, AC-30, AC-31, AC-32, AC-33, AC-34, AC-35
- Change:
  - `ContextAttachList` is presentational: `{ docs, paths, onChange, saving, unavailable, variant }`.
  - Helpers: `buildRows` (attached first, in order, then the rest; attached paths missing from the repo become "not found in this repo" with Detach), `filterRows` (case-insensitive), `toggle`, `moveTo`, `moveBy`, `attachedTokens`.
  - Each row has a drag handle (pattern from SkillsTab) with ↑/↓ keyboard moves, a checkbox (disabled with its size when `too_large`), path, type badge and Preview (`DocPreview`).
  - Counts: "<n> of <m> attached" and "≈ <n> tokens".
  - While the clone is not ready, the tab shows "documents unavailable" and makes no save calls.
  - An error toast appears on save failure (rollback from S7).
  - Agent `ContextTab` wires `useActiveRepo` + `useContextDocuments` + `useAgentContext` / `useSetAgentContext` (sending `repo_id`).
  - Add `{ key: "context", … }` to `TABS`.
- Acceptance: unit tests for each covered AC, including keyboard reordering (NFR-5).
- Anchors: `client/src/app/agents/[id]/_components/AgentEditor/constants.ts:12` — `TABS` · `client/src/app/agents/[id]/_components/AgentEditor/AgentEditor.tsx:31` — `TabBody` switch · `client/src/app/agents/[id]/_components/AgentEditor/_components/SkillsTab/SkillsTab.tsx:39` — drag-and-drop handlers to copy · `client/src/app/agents/[id]/_components/AgentEditor/_components/SkillsTab/useSkillLinks.ts:17` — save-full-ordered-set pattern
- Verify: `node .claude/agents/scripts/verify.mjs client --related client/src/components/project-context/ContextAttachList/ContextAttachList.tsx "client/src/app/agents/[id]/_components/AgentEditor/_components/ContextTab/ContextTab.tsx"`

**S10 [client] Skill editor Context tab** · Depends on: S9
- Files: create `client/src/app/skills/_components/SkillsListView/_components/SkillEditorModal/_components/SkillContextTab/{SkillContextTab.tsx, SkillContextTab.test.tsx, index.ts, styles.ts}` · modify `client/src/app/skills/_components/SkillsListView/_components/SkillEditorModal/SkillEditorModal.tsx`, `client/messages/en/skills.json`
- Covers: AC-26, AC-27, AC-28, AC-29, AC-30, AC-32, AC-33, AC-34, AC-35, AC-36
- Change:
  - In edit mode the modal gets `Tabs` (Details | Context). See A5 and Q4.
  - `SkillContextTab` is titled "Project context to use", shows "<n> attached", the inherit line and the attach list (`variant="skill"`, no token total).
  - A "Serializes as" box shows `## Project context` plus one line per attached path, in order.
- Acceptance: unit tests for each covered AC.
- Anchors: `client/src/app/skills/_components/SkillsListView/_components/SkillEditorModal/SkillEditorModal.tsx:79` — modal body to split into tabs · `client/src/app/agents/[id]/_components/AgentEditor/AgentEditor.tsx:21` — `Tabs` usage pattern
- Verify: `node .claude/agents/scripts/verify.mjs client --related client/src/app/skills/_components/SkillsListView/_components/SkillEditorModal/SkillEditorModal.tsx`

**S11 [client] Trace drawer: Specs read + Prompt assembly** · Depends on: S7
- Files: modify `client/src/components/runs/RunTraceDrawer/RunTraceDrawer.tsx`, `client/src/components/runs/RunTraceDrawer/_components/TraceBody/TraceBody.tsx`, `client/src/components/runs/RunTraceDrawer/_components/TraceBody/TraceBody.test.tsx`, `client/src/app/repos/[repoId]/pulls/[number]/page.tsx`, `client/src/app/agents/[id]/_components/AgentEditor/_components/StatsTab/_components/RunHistoryTable/RunHistoryTable.tsx`, `client/messages/en/runs.json`
- Covers: AC-49, AC-50, AC-51, AC-52
- Change:
  - Add a `repoId?: string | null` prop to the drawer and pass it to `TraceBody`. The PR page passes the route `repoId`; `RunHistoryTable` passes `traceRun.repo_id`.
  - The "Specs read" row lists `project_context` entries (path, tokens, status badge), falling back to `specs_read`.
  - Each path is a `Link` to `/repos/<repoId>/context?path=<encoded>`.
  - The specs `PromptBlock` label becomes "Project context — attached specs (untrusted) · N tokens" from `specs_tokens`. It is already collapsed by default and expands to the full text.
- Acceptance: unit tests for each covered AC.
- Anchors: `client/src/components/runs/RunTraceDrawer/RunTraceDrawer.tsx:19` — props · `client/src/components/runs/RunTraceDrawer/_components/TraceBody/TraceBody.tsx:46` — Specs read row · `…/TraceBody/TraceBody.tsx:88` — specs `PromptBlock` · `client/src/app/repos/[repoId]/pulls/[number]/page.tsx:189` and `…/RunHistoryTable/RunHistoryTable.tsx:97` — drawer call sites · `client/messages/en/runs.json:50` — `trace.prompt.specs`
- Verify: `node .claude/agents/scripts/verify.mjs client --related client/src/components/runs/RunTraceDrawer/_components/TraceBody/TraceBody.tsx client/src/components/runs/RunTraceDrawer/RunTraceDrawer.tsx`

**S12 [e2e] Sidebar flow + manual end-to-end check** · Depends on: S8
- Files: create `e2e/specs/12-project-context.flow.json`
- Covers: AC-20, AC-53
- Change:
  - Open `/repos/<seeded>/pulls`, wait for text, click "Project Context", then `wait --url /context`. This is read-only with no model call; the page may show the clone-not-ready state in the hermetic stack.
  - AC-53 manual check for the PR description:
    1. attach a doc stating "module api/ does not import db/ directly" to an agent;
    2. review a PR where `api/` imports `db/`;
    3. confirm a finding names the doc path, and that the trace shows it `read`.
- Acceptance: `npm run e2e:hermetic` passes flow 12; the manual check result is recorded in the PR.
- Verify: `cd e2e && npm run typecheck` (the flow runs in the hermetic e2e, not in `verify.mjs`)

### Execution batches
| Batch | Steps | Packages | After | Parallel with |
|---|---|---|---|---|
| B1 | S1, S3 | contracts, server | — | — |
| B2 | S2 | reviewer-core | B1 | B4 |
| B3 | S4, S5 | server | B2 | B4 |
| B4 | S7, S8 | client | B1 | B2, B3 |
| B5 | S6 | server | B3 | B6 |
| B6 | S9, S10 | client | B4 | B5 |
| B7 | S11 | client | B6 | B5 |
| B8 | S12 | e2e | B4 | — |

### Test plan
- reviewer-core: `test/prompt.test.ts` (labels, escaping, order, no section when empty, `assembly.specs` = sent text) and `test/run.test.ts` (same LLM call count).
- server unit:
  - `test/project-context-domain.test.ts`;
  - `test/documents-adapter.test.ts` (temp dir, symlink escape, `.git`, dot-folder, too large, truncation);
  - `test/project-context-service.test.ts` (port fakes, tokenizer fake, ci guard).
- server integration: `test/project-context.it.test.ts` (API ACs and NFR-1 timing with 1,000 small files) and `test/project-context-run.it.test.ts` (run ACs).
- client:
  - `ProjectContextView.test.tsx` + `helpers.test.ts`;
  - `ContextAttachList.test.tsx` + `helpers.test.ts`;
  - agent `ContextTab.test.tsx`;
  - `SkillContextTab.test.tsx`;
  - `TraceBody.test.tsx`.
- e2e: flow 12.
- Commands: `node .claude/agents/scripts/verify.mjs reviewer-core --full`, `… server --full --it` (Docker needed, check skipped = 0), `… client --full`, `cd server && pnpm lint:arch`, `cd e2e && npm run e2e:hermetic`. Use `--maxWorkers=2 --minWorkers=1` for any direct vitest run.

### Recommendations
- R1 Store attachments in two link tables, not `text[]` columns on `agents`/`skills`.
  - Why: `AgentsRepository.update` snapshots the agent's config into `agent_versions` (`agents/repository.ts:150-186`). A column on `agents` risks entering snapshots (AC-23, D11), while link tables also give an indexed usage count (AC-54).
  - Benefit: no change to the version code. Cost: two tables.
  - Needs user decision: yes (Q2).
- R2 Reuse `readContainedFile` (`platform/contained-read.ts:19`) for every document read instead of new fs code.
  - Benefit: one audited symlink and size guard (AC-9, AC-41).
  - Cost: none. Needs user decision: no.
- R3 Memoise token counts by realpath + mtime + size.
  - Why: tokenising up to 1,000 × 100 KB with js-tiktoken on every list request can exceed NFR-1's 2 s.
  - Benefit: repeat lists are nearly free. Cost: a small in-process map per container.
  - Needs user decision: no.
- R4 Delete the dead `useContextFiles` / `useReindexContext` (`client/src/lib/hooks/core.ts:122-137`) instead of adapting them.
  - Why: they target endpoints that never existed, and D16 drops reindex.
  - Benefit: no mixed query keys. Cost: none. Needs user decision: no.
- R5 Split into two PRs.
  - PR A: S1–S6 + S11, covering AC-1–AC-11, AC-21–AC-24, AC-37–AC-52, AC-54.
  - PR B: S7–S10 + S12, covering AC-12–AC-20, AC-25–AC-36, AC-53, AC-55, AC-56.
  - Benefit: smaller reviews, and the server can be verified first. Cost: PR B waits for PR A.
  - Needs user decision: yes (Q3).

### Risks & open questions
- [RISK] Path rules expressed in Zod would return 422 (`app.ts:135` `validation_error`), but AC-9 and AC-6 need 400. Validate in the domain and throw `AppError` codes that map to 400.
- [RISK] NFR-1 (≤ 2 s for 1,000 docs) depends on the tokenizer cost. R3 mitigates it, and the `.it` test measures it.
- [RISK] `reviews/run-executor.ts` is in the lint:arch baseline, so new imports there are not checked automatically. Review by hand that only `project-context/index.ts` is imported.
- [ASSUMPTION] A1 The save body carries an optional `repo_id` (the active repo), so AC-6 and the clone-containment part of AC-9 can be checked. Without it, or with a clone that is not ready, only the syntax rules apply.
- [ASSUMPTION] A2 A `too_large` document has `tokens: null`, because its content is never read.
- [ASSUMPTION] A3 The run budget (AC-42, NFR-3) counts each wrapped block plus the heading; the trace and the lists show raw document tokens.
- [ASSUMPTION] A4 "Finished clone" means `repos.clone_path` is set and the directory exists.
- [ASSUMPTION] A5 The skill Context tab appears only when editing an existing skill, since a new skill has no id yet (confirm via Q4).
- [ASSUMPTION] A6 There is no CI-run path in the server today; AC-45 is enforced by the `source` guard in `forRun` and its unit test.
- [ASSUMPTION] A7 `@devdigest/ui` has the `FileText` icon (used at `TraceBody.tsx:88` context) and `Checkbox`, `Markdown`, `EmptyState`, `ErrorState` exports (files exist under `vendor/ui/kit` and `vendor/ui/primitives`; the index exports are not confirmed).
- [ASSUMPTION] A8 Line numbers in Anchors for `trace.ts:157`, `schema.ts:14/47`, `agents.ts:49`, `core.ts:84` and `useSkillLinks.ts:17` are approximate; the symbols are confirmed.

### Questions for the user
1. Execution mode? — this feature spans 5 packages, a migration, both contract copies, 7 endpoints and 3 screens, so independent review pays off. Options: a) Multi-agent (Recommended): batches B1→B8 as in the table (B2‖B4, B3‖B4, B5‖B6, B7‖B5), then architecture-reviewer, correctness-reviewer and plan-verifier (gap) in parallel, one fix round, doc-writer (the server README API map and client route map change), plan-verifier (final), then `/pr-self-review full`. Skip test-writer, because the implementer writes the planned tests. b) Single agent: one implementer run for all 12 steps, then plan-verifier and `/pr-self-review`; cheaper, but a single context of over 250K tokens and no independent review.
2. Where should attachments be stored? — this decides how the versioning ACs (AC-23/24) and the usage count (AC-54) are built. Options: a) Two link tables `agent_context_docs` / `skill_context_docs` (Recommended; the plan assumes this) b) `text[]` columns on `agents` and `skills` (one less table, but the version-snapshot code must exclude them)
3. Ship as one PR or two? — this changes the order of the final gate and review. Options: a) One PR for the whole spec (Recommended, matches /run-plan) b) Two PRs: server + reviewer-core + trace drawer first, then the page, the Context tabs and e2e (R5)
4. Should the skill Context tab appear only when editing an existing skill? — a new skill has no id to attach paths to. Options: a) Only in edit mode (Recommended; the plan assumes this) b) Also in create mode, saving the attachments right after the skill is created (adds a two-step save and a failure path)

### User answers (2026-12-11)
- Q1 → a) Multi-agent (`/run-plan --mode multi`).
- Q2 → a) Two link tables `agent_context_docs` / `skill_context_docs`.
- Q3 → a) One PR for the whole spec. R5 is not applied.
- Q4 → a) Skill Context tab only in edit mode (A5 confirmed).

### Notes for reviewers
- Architecture-sensitive:
  - new module `project-context` and new adapter `adapters/documents` (port next to the adapter);
  - `reviews` → `project-context/index.ts` dependency;
  - `STATUS_BY_CODE` additions;
  - `nav.ts` in `@devdigest/ui` gains an app route (the existing pattern);
  - components shared by `/agents` and `/skills` go to `src/components/project-context/`;
  - the lint:arch baseline must not grow.
- Correctness-sensitive:
  - dedup and order across agent + skills;
  - a disabled skill is excluded at run time but an agent counts in usage whether or not it is enabled (D20);
  - budget cut semantics: the first doc over the budget and all later docs are cut;
  - `saveRunTrace` comes before `completeAgentRun`;
  - optimistic save rollback and last-write-wins;
  - the transaction around delete + insert of attachments;
  - `truncated` with exactly 1,000 vs 1,001 files;
  - the `assembly.specs` heading change for `assemblyText` / `assemblySlotChars` (`reviews/helpers.ts:105`).
- Security-sensitive:
  - user-supplied paths in the query and body (absolute, `..`, `\0`, non-`.md`, symlink escape);
  - repo document text goes into the user message only, wrapped by `wrapUntrusted`;
  - the label escaping in the `source="…"` attribute;
  - Markdown previews of untrusted content (raw HTML, link schemes);
  - no document text in logs (NFR-4);
  - `PROJECT_CONTEXT_GLOBS` is server config only;
  - every query is workspace-scoped through joins to `agents`, `skills` and `repos`.
