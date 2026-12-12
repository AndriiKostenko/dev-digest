# Project Context (client reference)

Screens and hooks for Project Context. The server side is described in
[../../server/docs/project-context.md](../../server/docs/project-context.md).

## Hooks

`src/lib/hooks/project-context.ts` holds every data hook; `projectContextKeys` is the query-key factory.

| Hook | Endpoint |
|---|---|
| `useContextDocuments(repoId)` | `GET /repos/:id/context` |
| `useContextDocument(repoId, path)` | `GET /repos/:id/context/file?path=` |
| `useContextUsage(path)` | `GET /context/usage?path=` (no retry) |
| `useAgentContext(id)` / `useSkillContext(id)` | `GET /agents/:id/context`, `GET /skills/:id/context` |
| `useSetAgentContext(id)` / `useSetSkillContext(id)` | `PUT` on the same paths |

The save hooks update the cache optimistically and send the full ordered list. Saves for one owner share
a mutation scope, so they reach the server in click order. While a newer save for that owner is pending,
an older save neither rolls back nor writes its response. On error the last settled save restores the
previous list, and only the last settled save refetches the owner's list and the usage counts.

## Project Context page

Route `/repos/:repoId/context` (`ProjectContextView`). It is read-only: documents are edited in the repo.

- A list of documents (path, type badge, tokens or "too large") beside a Markdown preview (`DocPreview`).
- `?path=` selects a listed document. With no `?path=` the first document is selected. A `?path=` that is
  not in the list shows a "Document not found" state and is never fetched.
- "Used by N agents" shows next to the selected path. It is hidden when the usage request fails.
- States: skeleton rows while loading, an error state with retry (the API message is shown, so
  `clone_not_ready` reads as the server's text), an empty state "No spec files yet" that names the searched
  globs, and a banner when the list is `truncated`.
- Resync (`useResync`) calls `POST /repos/:id/refresh`, which only starts the clone job. It then polls the
  repos list every 1.5 s until the repo's `last_polled_at` changes and reloads the document list. If it
  never changes it reloads after 120 s.

The sidebar entry "Project Context" is the `context` item in `src/vendor/ui/nav.ts`.

## Context tabs

`ContextAttachList` (`src/components/project-context/ContextAttachList`) is shared by both tabs. It gets the
repo's documents and the attached paths and reports each change as the full new ordered list.

- Attached rows come first in attachment order, then the other listed documents. An attached path that the
  repo does not contain shows "not found in this repo" with a Detach button.
- Each attached row has a drag handle; ArrowUp and ArrowDown on the handle move it by one place.
- A checkbox attaches or detaches. A `too_large` document that is not attached cannot be checked.
- A filter box matches paths case-insensitively. Preview opens `DocPreview` inline.
- The `agent` variant shows "n of m attached" and the attached token total. The `skill` variant shows "n attached".
- While there is no repo or the clone is not ready, the list is read-only and shows the saved paths. It never saves.

The agent editor has a "Context" tab (`ContextTab`), which saves with the active repo's `repo_id`. The skill
editor panel at `/skills/<id>` has a Context tab (`SkillContextTab`) that adds a "Serializes as" box: the
`## Project context` heading and one line per attached path. Attachments save on their own, without the
Config tab's Save button. Skill rows use the `skill` variant of `AttachRow`: file name, muted folder, tokens
and an icon-only eye button, with no `#n` and no type badge. See [skill-editor-panel.md](skill-editor-panel.md).

## Run trace drawer

`RunTraceDrawer` takes an optional `repoId` and passes it to `TraceBody`. The PR page passes the route
`repoId`, and the agent run history passes the run's `repo_id`.

- "Specs read" lists each `project_context` entry with its path, tokens and a `read`, `missing` or `cut`
  badge. Each path links to `/repos/<repoId>/context?path=<path>`. Without `repoId` the path is plain text.
- For traces without `project_context`, the row falls back to the `specs_read` paths.
- The prompt block for specs is labelled "Project context — attached specs (untrusted)", followed by the
  token count when `specs_tokens` is present. It is collapsed by default and expands to the full text.
