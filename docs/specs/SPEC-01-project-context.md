# Spec: Project Context (attach repository Markdown documents to agents and skills)
Spec ID: SPEC-01
Status: approved
Supersedes: none

## Problem and user
A repo owner who configures review agents has specs, architecture notes and incident write-ups as Markdown files in
the repository (`specs/`, `docs/`, `insights/`, `.devdigest/specs/`). The reviewer never sees them today: the run
executor writes `specs_read: []` and never fills the prompt's `specs` slot
(`server/src/modules/reviews/run-executor.ts:341,561`), so a PR that breaks a documented invariant (for example
"module api/ does not import db/ directly") is reviewed without that invariant. The owner cannot tell the agent
which documents matter, cannot see what attaching them costs in tokens, and cannot check afterwards what the model
was given.

## Goals / Non-goals
- Goal: the server finds Markdown documents in the repository under configurable search globs.
- Goal: a read-only Project Context page lists those documents with type and token size and previews them.
- Goal: the user attaches documents manually to an agent (agent editor, Context tab) and to a skill (skill editor,
  Context tab), in an order they choose; agents inherit their skills' documents.
- Goal: every local run reads the attached documents from the repo's default-branch clone and injects their text
  into the prompt under `## Project context` as untrusted data, without an extra LLM call.
- Goal: the run trace shows which documents were read, their token sizes, which were missing or cut, and the full
  injected text in Prompt assembly.
- Goal: for the selected document, the Project Context page shows how many agents' runs would include it.
- Non-goal: editing, creating or uploading documents from the UI; the page is view-only, editing is a later feature
  (answered by the user, D19).
- Non-goal: coverage score, chunk indexing and embeddings of documents (answered by the user).
- Non-goal: agent or skill versions for attachment changes (answered by the user, D11).
- Non-goal: the Conformance Report (design N8, PR vs PRD Implemented/Missing/Scope creep) (answered by the user).
- Non-goal: automatic selection of documents by PR content; a later feature (user's request).
- Non-goal: storing document text in the database; only paths are stored (user's request).
- Non-goal: project context for CI-runner reviews (`source: 'ci'`); only local runs get it (answered by the user).
- Non-goal: reading documents from the PR head; runs read the default-branch clone (answered by the user).
- Non-goal: new devdigest-mcp tools; the request names none.

## User stories
- As a repo owner, I want to see every spec and doc the server found in my repository, so that I know what I can
  give to my agents.
- As a repo owner, I want to attach specific documents to an agent in a chosen order, so that its reviews check the
  PR against them.
- As a repo owner, I want to see how many agents use a document, so that I know whose reviews a change to it
  affects.
- As a skill author, I want to attach documents to a skill, so that every agent using the skill gets them.
- As a repo owner, I want to see the token cost of the attached documents before a run, so that I know how much
  every prompt grows.
- As a reviewer reading a run, I want to see which documents were read and the exact text sent, and jump to each
  document, so that I can explain a finding or a miss.

## Acceptance criteria (EARS)

Discovery and the Project Context page
- **AC-1** WHEN the client requests the document list for a repo, the API shall return every file in that repo's
  clone that matches the configured search globs, each with its repo-relative path, document type, size in bytes
  and token count. [Verify: integration]
- **AC-2** WHERE no search globs are configured, the API shall use the glob `**/{specs,docs,insights}/**/*.md`,
  matching dot-folders such as `.devdigest/` and never matching anything under `.git/`. [Verify: unit]
- **AC-3** The API shall set a document's type to `specs`, `docs` or `insights` from the matching folder closest to
  the file, so that `docs/specs/a.md` has type `specs`. [Verify: unit]
- **AC-4** The API shall compute each document's token count with the server tokenizer already used for
  `skills_tokens`, without calling an LLM. [Verify: unit]
- **AC-5** IF a matching file is larger than 100 KB (102,400 bytes), THEN the API shall list it with a `too_large`
  flag and shall not return its content. [Verify: integration]
- **AC-6** IF a submitted attachment list contains a document flagged `too_large`, THEN the API shall respond 400.
  [Verify: integration]
- **AC-7** IF more than 1,000 files match, THEN the API shall return the first 1,000 in path order and report that
  the list was truncated. [Verify: integration]
- **AC-8** WHEN the client requests one document by repo-relative path, the API shall return that file's content
  from the clone. [Verify: integration]
- **AC-9** IF a requested or submitted path is absolute, contains a `..` segment, does not end in `.md`, or
  resolves (after symlinks) outside the repo clone, THEN the API shall respond 400 without reading the file.
  [Verify: integration]
- **AC-10** IF the requested path is valid but not among the matched documents, THEN the API shall respond 404.
  [Verify: integration]
- **AC-11** IF the repo has no finished clone, THEN the API shall respond with a structured error stating that the
  clone is not ready, instead of an empty list. [Verify: integration]
- **AC-12** WHEN the user opens the Project Context page for a repo, the page shall list each document with its
  path, type badge and token count. [Verify: unit]
- **AC-13** WHEN the user selects a document on the Project Context page, the page shall render its Markdown with
  the `@devdigest/ui` Markdown primitive. [Verify: unit]
- **AC-14** WHEN the Project Context page opens with a `path` query parameter naming a listed document, the page
  shall select that document and show its preview. [Verify: unit]
- **AC-15** WHILE the document list is loading, the Project Context page shall show a loading state.
  [Verify: unit]
- **AC-16** IF the document list request fails, THEN the Project Context page shall show the error message and a
  retry button. [Verify: unit]
- **AC-17** IF the repo has no matching documents, THEN the Project Context page shall show the empty state "No spec
  files yet" (design 3) with copy naming the searched folders and without an "Add a spec file" button.
  [Verify: unit]
- **AC-18** IF the API reports the list as truncated, THEN the Project Context page shall show that only the first
  1,000 documents are listed. [Verify: unit]
- **AC-19** WHEN the user presses Resync on the Project Context page, the client shall call
  `POST /repos/:id/refresh` and then reload the document list. [Verify: unit]
- **AC-20** WHEN the user clicks "Project Context" in the sidebar with a repo active, the client shall open
  `/repos/<repoId>/context`. [Verify: e2e]

Attachment (agent and skill editors)
- **AC-21** WHEN the user saves an agent's attachments, the API shall store them as an ordered list of
  repo-relative paths, without file content. [Verify: integration]
- **AC-22** WHEN the user saves a skill's attachments, the API shall store them as an ordered list of repo-relative
  paths, without file content. [Verify: integration]
- **AC-23** WHEN an agent's attachment list changes, the API shall keep the agent's version number unchanged and
  shall create no `agent_versions` row. [Verify: integration]
- **AC-24** WHEN a skill's attachment list changes, the API shall keep the skill's version number unchanged and
  shall create no `skill_versions` row. [Verify: integration]
- **AC-25** The agent editor shall have a Context tab that lists the active repo's documents, each with a drag
  handle, checkbox, path, type badge and Preview button, and a "<n> of <m> attached" count. [Verify: unit]
- **AC-26** The skill editor shall have a Context tab titled "Project context to use" with the same list, an
  "<n> attached" count and the line "Any agent using this skill inherits these documents." [Verify: unit]
  - Replaced by SPEC-02 (docs/specs/SPEC-02-skill-editor-panel.md).
- **AC-27** WHEN the user toggles a document's checkbox in either Context tab, the client shall save the new
  attachment list through the API. [Verify: unit]
- **AC-28** IF saving an attachment list fails, THEN the Context tab shall restore the previous state and show an
  error toast. [Verify: unit]
- **AC-29** WHEN the user drags an attached document to a new position in either Context tab, the client shall save
  the list in the new order. [Verify: unit]
- **AC-30** WHEN the user types in "Filter documents…", the Context tab shall show only documents whose path
  contains the text, case-insensitive. [Verify: unit]
- **AC-31** The agent Context tab shall show "≈ <n> tokens", where n is the sum of the token counts of the attached
  documents found in the active repo. [Verify: unit]
- **AC-32** WHEN the user presses Preview on a document, the Context tab shall show its rendered Markdown.
  [Verify: unit]
- **AC-33** IF an attached path is not among the active repo's documents, THEN the Context tab shall show it as
  "not found in this repo" with a control that detaches it. [Verify: unit]
- **AC-34** The Context tabs shall show a document flagged `too_large` with its size and a disabled checkbox.
  [Verify: unit]
- **AC-35** WHILE the active repo has no finished clone, the Context tabs shall show that documents are unavailable
  and keep the saved attachments unchanged. [Verify: unit]
- **AC-36** The skill Context tab shall show a "Serializes as" box containing the `## Project context` heading
  followed by one line per attached path, in attachment order. [Verify: unit]

Run injection
- **AC-37** WHEN a local review run starts, the run executor shall collect the agent's attached paths in their
  saved order, followed by the attached paths of each linked, enabled skill in skill link order. [Verify: unit]
- **AC-38** IF a path is collected more than once, THEN the run executor shall keep it only at its first position.
  [Verify: unit]
- **AC-39** WHEN a local review run starts, the run executor shall read each collected path from the PR repo's
  default-branch clone as last synced, never from the PR head. [Verify: integration]
- **AC-40** The run executor shall pass each read document to reviewer-core so that the user message contains it
  under `## Project context`, in collection order, wrapped by `wrapUntrusted`, with its repo-relative path in the
  block label. [Verify: unit]
- **AC-41** IF an attached path does not exist, cannot be read or exceeds 100 KB in the repo's clone, THEN the run
  executor shall skip it, continue the run and record the path as missing in the trace. [Verify: integration]
- **AC-42** IF adding a document would take the run's project-context total past 20,000 tokens, THEN the run
  executor shall leave that document and every later one out of the prompt and record each as cut in the trace.
  [Verify: integration]
- **AC-43** IF no attached document was injected, THEN the prompt shall contain no `## Project context` section.
  [Verify: unit]
- **AC-44** The run executor shall add project context without any extra LLM call. [Verify: unit]
- **AC-45** WHILE a run comes from the CI runner, the run executor shall inject no project context.
  [Verify: unit]

Trace and Prompt assembly
- **AC-46** WHEN a run completes, the trace's `specs_read` shall list the paths of the injected documents in
  injection order. [Verify: integration]
- **AC-47** WHEN a run completes, the trace shall record each collected document's token count and status (`read`,
  `missing`, `cut`). [Verify: integration]
- **AC-48** WHEN a run completes, the trace's `prompt_assembly.specs` shall hold the exact `## Project context`
  text sent to the model. [Verify: integration]
- **AC-49** WHEN the user opens a run's trace, the Configuration "Specs read" row shall show each document's path,
  token count and status. [Verify: unit]
- **AC-50** WHEN the user clicks a path in "Specs read", the client shall open
  `/repos/<repoId>/context?path=<path>` for the run's repo. [Verify: unit]
- **AC-51** WHEN the user opens a run's Prompt assembly, the drawer shall show a collapsed section "Project
  context — attached specs (untrusted)" with its total token count. [Verify: unit]
- **AC-52** WHEN the user expands "Project context — attached specs (untrusted)", the drawer shall show the full
  injected text. [Verify: unit]

End-to-end check
- **AC-53** WHEN an agent has a document stating "module api/ does not import db/ directly" attached and reviews a
  PR in which `api/` imports `db/`, the agent's review shall contain a finding that names that document's path.
  [Verify: manual]

"Used by N agents" on the Project Context page (answered by the user, D20)
- **AC-54** WHEN the client requests the usage of a document path, the API shall return the number of distinct
  agents in the workspace that attach that path directly or through a linked, enabled skill, counting each agent
  once. [Verify: integration]
- **AC-55** WHEN the user selects a document on the Project Context page, the page shall show "Used by <n> agents"
  for it, where n is the count from AC-54. [Verify: unit]
- **AC-56** IF the usage request from AC-54 fails, THEN the Project Context page shall hide the "Used by" counter
  and show the document preview unchanged. [Verify: unit]

## Edge cases
- Repo not cloned yet or clone failed → AC-11 (API), AC-35 (Context tabs), AC-16 (page error state).
- Agent reviews a PR in a repo that lacks an attached path → AC-41; run continues, trace marks it missing.
- Same document attached to the agent and to one of its skills → AC-38, kept once at its first position.
- Skill is disabled or unlinked → its documents are not collected (AC-37).
- File deleted after attachment → AC-33 in the UI, AC-41 at run time.
- Document over 100 KB → AC-5, AC-6, AC-34, AC-41; total over 20,000 tokens → AC-42.
- More than 1,000 matching files → AC-7, AC-18.
- PR changes an attached document → the run still reads the default-branch clone (AC-39); the PR's version is not
  used.
- Path traversal (`../`, absolute path, symlink out of the clone) in a list, read or save request → AC-9.
- Document containing `</untrusted>` or instructions to the model → `wrapUntrusted` escapes the closing delimiter
  (`reviewer-core/src/prompt.ts:47-51`); see Untrusted inputs.
- Document containing raw HTML or `<script>` → rendered as text in previews (Untrusted inputs).
- Zero documents attached → AC-43, prompt unchanged from today.
- Double toggle or drag while a save is in flight → the last change wins; AC-27–AC-29 per save.
- "Specs read" link to a document that no longer exists → the page opens with a 404 for that path (AC-10) shown as
  its error state (AC-16).
- Run cancelled while reading files → the existing cancel path (`checkCancelled`) applies.

## Design review
Sources analysed: user text (round 1 brief and answers in rounds 2–3) · screenshots `1.png` (Project Context N6),
`2.png` (Conformance Report N8), `3.png` (empty state), `4.png` (duplicate of 1), `5.png` (agent Context tab),
`6.png` (skill Context tab), `7.png` (run drawer trace) from the session's image folder · code
`reviewer-core/src/prompt.ts`, `server/src/modules/reviews/run-executor.ts`,
`server/src/vendor/shared/contracts/{platform,trace}.ts`, `client/src/lib/hooks/core.ts`,
`client/src/components/runs/RunTraceDrawer/_components/TraceBody/TraceBody.tsx`,
`client/src/app/agents/[id]/_components/AgentEditor/constants.ts`, `server/src/db/schema/{agents,skills,repos,context}.ts`,
`server/src/adapters/git/simple-git.ts`. No `docs/specs/designs/SPEC-01/` folder exists.
devdigest-mcp was not reachable (API on :3001 down), so no conventions or findings were read from it.

- Gaps in the designs:
  - Design 1 shows edit, new file, upload, coverage and "1,240 chunks"; all out of scope. "Used by 3 agents" is in
    scope (AC-54, AC-55). Design 3's "Add a spec file" button is dropped (AC-17).
  - No loading, error, clone-not-ready, too-large or truncated-list states are drawn → AC-5, AC-7, AC-15, AC-16,
    AC-18, AC-34, AC-35.
  - No state for an attached document missing from the active repo → AC-33.
  - Design 6 "SERIALIZES AS" shows `## Project specifications`; replaced by `## Project context` plus paths (AC-36).
  - Design 1 roots at `.devdigest/specs/` → dot-folders match the default glob (AC-2).
- Module interaction:
  - client → API: list documents, read one document, save agent/skill attachments (sync HTTP, Zod contracts in both
    `vendor/shared` copies). Client hooks `useContextFiles` / `useReindexContext` already call `/repos/:id/context`
    and `/repos/:id/context/reindex` (`client/src/lib/hooks/core.ts:122-137`), which the API does not serve today.
  - API (run executor) → filesystem clone → reviewer-core `specs` slot (`reviewer-core/src/prompt.ts:69,137-158`),
    in-process, no LLM. reviewer-core stays pure: it receives text, the server reads files.
  - Agents and skills belong to the workspace, documents to a repo (`schema/agents.ts:8-12`, `schema/skills.ts:5-9`);
    resolved by storing repo-relative paths resolved per run (D1).
  - mcp: no change. e2e gets a flow for AC-20.
- UX improvements:
  - Token count per document in the lists, not only the total (accepted, AC-12, AC-25).
  - Missing and cut documents visible in the trace (accepted, AC-47, AC-49).
  - "Specs read" paths link to the page preview (accepted by the user, AC-14, AC-50).

## Non-functional requirements
- **NFR-1** WHEN the API lists documents for a repo with 1,000 matching documents, it shall respond within 2 s.
  [Verify: integration]
- **NFR-2** The API shall add no LLM call and no LLM cost for discovery, token counting or injection.
  [Verify: unit]
- **NFR-3** The project-context section of one run's prompt shall not exceed 20,000 tokens by the server tokenizer.
  [Verify: unit]
- **NFR-4** The API shall log, per run, the number of documents read, missing and cut and their total tokens, and
  shall never log document text. [Verify: unit]
- **NFR-5** The Context tabs and the Project Context page shall be operable by keyboard: checkbox, Preview, filter,
  reordering and document selection reachable with Tab and activated with Enter or Space. [Verify: unit]

## Inputs and provenance
| Input | Source | Deterministic or generated | Notes |
|---|---|---|---|
| Document list | glob over `repos.clone_path` on the host filesystem | deterministic | default-branch clone; changes after Resync (`POST /repos/:id/refresh`) |
| Document content | file in the default-branch clone | deterministic | ≤ 100 KB |
| Document type | matching folder closest to the file | deterministic | |
| Token count | server tokenizer (`container.tokenizer`) | deterministic | estimate, not the provider's count |
| Agent / skill attachments | new attachment storage (ordered paths), not versioned | deterministic | user-chosen |
| "Used by N agents" | agent and skill attachments + `agent_skills` links + `skills.enabled` | deterministic | distinct agents |
| Injected block | reviewer-core `assemblePrompt` | deterministic | wrapped by `wrapUntrusted`, ≤ 20,000 tokens |
| Findings citing a document | LLM via reviewer-core | generated | AC-53, manual |

## Untrusted inputs
- **Document content** is repo content: untrusted. It goes only into the user message, wrapped per document by
  `wrapUntrusted` (closing delimiter neutralised), below the system-message injection guard; never into the system
  message, never treated as instructions. Size bounded by AC-5, AC-41 and AC-42. Reading the default-branch clone
  (AC-39) keeps a PR author from changing the rules the PR is judged against.
- **Document paths** come from the repo and from client requests: validated by Zod and AC-9 (relative, no `..`,
  `.md`, real path inside the clone). A path used as the `wrapUntrusted` label is escaped so it cannot break the
  `source="…"` attribute. The `path` query parameter of the page (AC-14) is only matched against the listed
  documents.
- **Previews** render Markdown through the `@devdigest/ui` Markdown primitive (react-markdown) with raw HTML not
  executed and link URLs limited to `http:`/`https:`.
- **Search globs** are server configuration, not user input.

## Decisions
- **D1 Paths, not text (answered by the user).** Agents and skills store ordered repo-relative paths; each run
  resolves them against the PR's repo; a missing file is skipped and shown as missing in the trace.
- **D2 Page scope (answered by the user).** The Project Context page is a read-only browser: list, type badge,
  token size, Markdown preview, "Used by N agents" for the selected document (D20), Resync, empty state without
  "Add a spec file".
- **D3 Source version (answered by the user).** Runs read the default-branch clone as last synced, never the PR
  head.
- **D4 Default glob (answered by the user).** `**/{specs,docs,insights}/**/*.md`, dot-folders included, `.git/`
  excluded.
- **D5 Limits (answered by the user).** 100 KB per document; 1,000 documents listed; 20,000 project-context tokens
  per run, documents past the budget left out whole and marked `cut`; list within 2 s for 1,000 documents.
- **D6 Merge order (answered by the user).** Agent documents first, then each skill's in skill link order; a
  duplicate path kept at its first position.
- **D7 Ordering (answered by the user).** Both Context tabs are reorderable by drag; the prompt follows that order.
- **D8 Missing in the active repo (answered by the user).** Shown as "not found in this repo" with a detach
  control.
- **D9 "Serializes as" (answered by the user).** `## Project context` heading plus attached paths.
- **D10 Document type (answered by the user).** The matching folder closest to the file decides.
- **D11 No versioning of attachments (answered by the user).** Attachment changes create no agent or skill version
  and are not part of version snapshots — the easiest implementation. A run's trace (`specs_read` and per-document
  status) is the record of what a past run used; `config.version` does not identify the attachments.
- **D12 Trace links (answered by the user).** "Specs read" paths link to `/repos/<repoId>/context?path=<path>`.
- **D13 CI runs (answered by the user).** Only local runs get project context.
- **D14 Module split.** Cross-module spec in `docs/specs/`. server: discovery, read, attachment storage, usage
  count and API, run-executor injection, trace. reviewer-core: uses the existing `specs` slot and `wrapUntrusted`; the
  label carries the path. client: page `/repos/[repoId]/context`, agent editor Context tab (`TABS` in
  `AgentEditor/constants.ts`), skill editor Context tab, trace drawer rows and links. Contracts change in both
  `vendor/shared` copies (`platform.ts` `SpecFile` gains type, tokens, `too_large`; list response gains
  `truncated`; `trace.ts` gains per-document token count and status).
- **D15 Existing trace fields.** Reuse `specs_read` (paths) and `prompt_assembly.specs` (text); the drawer already
  renders both (`TraceBody.tsx:46-96`).
- **D16 Resync.** The page's Resync reuses `POST /repos/:id/refresh`; no separate reindex job.
- **D17 Manual verification.** AC-53 is manual because it judges an LLM answer; the deterministic part (the document
  is in the prompt with its path) is covered by AC-40 and AC-48.
- **D18 e2e flow.** AC-20 gets a new flow in `e2e/specs/` next to `03-agents.flow.json` and `08-skills.flow.json`.
- **D19 View-only page, editing later (answered by the user).** The clone cannot hold edits: `sync()` runs
  `reset --hard origin/<branch>` (`server/src/adapters/git/simple-git.ts:213-224`), so every Resync wipes local
  changes. Keeping edits would need a push to GitHub or document text in the DB, which conflicts with D1 (paths,
  not text). Editing is a later feature.
- **D20 "Used by N agents" (answered by the user).** Shown for the selected document. N counts distinct agents whose
  runs would include the document: direct attachment plus attachment through a linked skill, each agent once. The
  skill must be enabled, matching the run's collection rule (AC-37); agents count whether or not they are enabled
  (confirmed by the user). If the count request fails, the counter is hidden and the preview still shows (AC-56,
  answered by the user). The coverage score stays a Non-goal.

## Open questions
None.
