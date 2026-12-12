# Spec: Onboarding Generator (repository tour)
Spec ID: SPEC-03
Status: approved
Supersedes: none

## Problem and user
A developer who joins a repository imported into DevDigest has no map of it. Today they read the README, guess the
entry points and grep for routes; on a large repository (10k+ files) this takes days, and nothing in DevDigest
helps: the earlier tour (`onboarding` table, `server/src/prompts/onboarding.system.md`, the `onboarding` feature
model) has no route, no service and no screen left. The repository index (`repo-intel`) already holds the facts a
tour needs (import graph, PageRank file rank, HTTP endpoints), but nobody can see them as a reading guide.

The feature generates a per-repository tour with five parts: architecture overview, critical paths, how to run
locally, guided reading path and first tasks. Deterministic facts come from the index and the clone; exactly one
structured LLM call turns them into prose. When the index is incomplete or the model fails, the page shows the
deterministic skeleton and names the reason, never a "complete" tour it does not have.

## Goals / Non-goals
- Goal: a new developer of this repository reads one page that tells them what the system is, which files matter,
  how to run it, in which order to read the code and what to try first (answered by the user, D1).
- Goal: one tour per repository, built on demand, the latest kept, read-only (answered by the user).
- Goal: an honest status: coverage ("X of Y source files indexed"), index state, ranking method and model failure
  are visible on the page (answered by the user, D2, D4, D6).
- Goal: each generation makes exactly one LLM call, and its count and cost can be read in the API log (user's demo).
- Non-goal: using the tour in review prompts or any reviewer-core change (answered by the user).
- Non-goal: editing the tour, exporting it, or a public share link (answered by the user: read-only).
- Non-goal: changing the indexer, its 5,000-file limit or its file selection (answered by the user, D2).
- Non-goal: git churn (hotness) in the ranking; the clone stays shallow (answered by the user, D6).
- Non-goal: parsing non-JS/TS source; the indexer supports `.ts .tsx .js .jsx .mjs .cjs` only
  (`server/src/modules/repo-intel/constants.ts:14`).
- Non-goal: the add-repository screen at `/onboarding` (`client/src/app/onboarding/page.tsx`); it keeps its route and
  e2e flow `06-onboarding.flow.json`.

## User stories
- As a developer new to a repository, I want an architecture overview with a diagram, so that I know the main parts
  before I open a file.
- As a developer new to a repository, I want the critical files with a reason each, so that I know what not to
  break.
- As a developer new to a repository, I want copyable run commands taken from the repository's own scripts, so that
  I can start it locally without guessing.
- As a developer new to a repository, I want a reading order ranked by the import graph, so that I read
  foundational files first.
- As a developer new to a repository, I want first tasks, so that I can make a safe first change.
- As a developer, I want to see when the tour is partial and why, so that I do not trust a tour built from a third of
  the code.
- As the DevDigest maintainer, I want the LLM call count and cost of each generation in the log, so that I can prove
  one call per tour in the demo.

## Acceptance criteria (EARS)

Entry point, route and layout
- **AC-1** The sidebar WORKSPACE group shall list "Onboarding Tour" between "Pull Requests" and "Project Context",
  linking to `/repos/<activeRepoId>/onboarding`. [Verify: unit]
- **AC-2** WHEN the user clicks "Onboarding Tour" in the sidebar, the client shall open
  `/repos/<repoId>/onboarding` as a full page inside the app shell, not a modal or drawer. [Verify: unit, e2e]
- **AC-3** WHILE the path is `/repos/<repoId>/onboarding`, the sidebar shall mark "Onboarding Tour" as active.
  [Verify: unit]
- **AC-4** WHILE the path is `/onboarding` (add repository), the sidebar shall not mark "Onboarding Tour" as active.
  [Verify: unit]
- **AC-5** The tour page breadcrumb shall read `<owner/name> > Onboarding Tour`, with `<owner/name>` linking to
  `/repos/<repoId>/pulls`. [Verify: unit]
- **AC-6** The tour page header shall read "Onboarding for <repo name>", with the repo name in the accent mono
  style. [Verify: unit]
- **AC-7** The tour page shall show a left "On this page" list with the five sections in this order: Architecture
  overview, Critical paths, How to run locally, Guided reading path, First tasks. [Verify: unit]
- **AC-8** WHEN the user clicks an entry in "On this page", the client shall scroll that section's card into view.
  [Verify: e2e]
- **AC-9** WHILE a section's card is the topmost card in the viewport, the "On this page" list shall highlight that
  section's entry. [Verify: manual]
- **AC-10** The tour page shall render each section as a collapsible card with an icon, a title and a chevron, expanded on page
  load. [Verify: unit]
- **AC-11** WHEN the user clicks a section card's header, the client shall toggle that card between collapsed and
  expanded. [Verify: unit]

Reading the tour (API)
- **AC-12** WHEN the client requests `GET /repos/:id/onboarding`, the API shall return the stored tour, or the
  deterministic skeleton when none is stored, together with the tour status, coverage and generation time.
  [Verify: integration]
- **AC-13** WHEN the API serves `GET /repos/:id/onboarding`, the API shall make zero LLM calls. [Verify: integration]
- **AC-14** IF the repository id does not belong to the caller's workspace, THEN the API shall answer
  `GET /repos/:id/onboarding` and `POST /repos/:id/onboarding/generate` with 404 and no tour data.
  [Verify: integration]
- **AC-15** The API shall keep at most one stored tour per repository, built from the default-branch clone at the
  last indexed commit, and shall store that commit SHA with the tour. [Verify: integration]

Generating the tour
- **AC-16** WHEN the user presses "Generate" (no stored tour) or "Regenerate" (a stored tour exists), the client
  shall call `POST /repos/:id/onboarding/generate`. [Verify: unit]
- **AC-17** WHEN the API handles `POST /repos/:id/onboarding/generate`, the API shall make exactly one structured LLM call
  with no retries, using the provider and model set for the `onboarding` feature in Settings → Feature Models.
  [Verify: integration]
- **AC-18** The generation's LLM request shall set an output cap of 4,000 tokens (`maxTokens`) and a timeout of 180
  seconds. [Verify: unit]
- **AC-19** IF the deterministic facts exceed 12,000 input tokens, THEN
  the API shall drop facts about the lowest-ranked files first until the prompt fits. [Verify: unit]
- **AC-20** WHEN a generation succeeds, the API shall replace the repository's stored tour with the new one.
  [Verify: integration]
- **AC-21** WHILE a generation for a repository is running, WHEN another generate request for that repository
  arrives, the API shall answer it with the result of the running generation, without a second LLM call.
  [Verify: integration]
- **AC-22** WHILE a generation is running, the tour page shall disable "Regenerate" and show "Generating…".
  [Verify: unit]
- **AC-23** IF the LLM call fails, times out or returns output that fails schema validation, THEN the API shall
  respond with an error that names the provider and model and points to Settings → Feature Models, and shall
  keep the previously stored tour unchanged. [Verify: integration]
- **AC-24** IF no tour was ever generated and the LLM call fails, THEN the tour page shall show the deterministic
  skeleton with the status "Model unavailable: showing facts only". [Verify: unit]

Observability (demo)
- **AC-25** WHEN a generation ends, successful or not, the API shall write one `info` log line with the message
  `onboarding generated` and the fields `repoId`, `provider`, `model`, `llmCalls`, `tokensIn`, `tokensOut`,
  `costUsd`, `durationMs`, `tourStatus` and `droppedItems`. [Verify: integration]
- **AC-26** The `llmCalls` field of the `onboarding generated` log line shall equal the number of LLM requests sent
  during that generation. [Verify: integration]
- **AC-27** IF the provider reports no cost and no price is known for the model, THEN the log line shall carry
  `costUsd: null`, never `0`. [Verify: unit]
- **AC-28** The `onboarding generated` log line shall contain no prompt text, file content or API key.
  [Verify: integration]

Honest status and coverage
- **AC-29** The API shall give every tour exactly one status: `complete`, `partial`, `skeleton` or `unavailable`.
  [Verify: unit]
- **AC-30** IF the repository's index state `status` is not `full`, THEN the API shall mark the tour `partial` (or
  `skeleton` when no LLM output exists), whatever value the index's `degraded` flag has. [Verify: unit]
- **AC-31** IF the indexer bounded the walk (more JS/TS files than it indexed, `stats.bounded > 0`), THEN the API
  shall mark the tour `partial` even when the index state `status` is `full`. [Verify: unit]
- **AC-32** IF the index holds zero indexed files, THEN the API shall mark the tour `partial` with the reason
  `no_supported_files`. [Verify: unit]
- **AC-33** WHERE repo-intel is disabled (`REPO_INTEL_ENABLED=false`), the API shall mark the tour `partial` with the
  reason `index_disabled`. [Verify: integration]
- **AC-34** The API shall mark a tour `complete` only when the index state is `full`, nothing was bounded, and the
  LLM output passed validation. [Verify: unit]
- **AC-35** The tour page subtitle shall read "Indexed X of Y JS/TS source files", where X is the indexed file count
  and Y the JS/TS files found in the clone. [Verify: unit]
- **AC-36** WHILE the tour status is `partial`, the tour page shall show a status banner that names every reason in
  words (for example "Partial: 5,000 of 12,450 JS/TS files indexed"). [Verify: unit]
- **AC-37** The tour page shall show the note "Ranked by import graph; recent churn unavailable" next to the
  guided reading path. [Verify: unit]
- **AC-38** The tour page shall show the time the tour was generated as relative time, with the exact timestamp on
  hover, as "Generated <relative time>". [Verify: unit]

No clone, clone in progress
- **AC-39** WHILE the repository has no clone and a clone job is queued or running, the tour page shall show a
  status card "Clone in progress" instead of the sections. [Verify: unit]
- **AC-40** WHILE the repository has no clone and no clone job is queued or running, the tour page shall show a
  status card "Clone missing" with a "Resync" button. [Verify: unit]
- **AC-41** WHEN the user presses "Resync" on the "Clone missing" card, the client shall call
  `POST /repos/:id/refresh`. [Verify: unit]
- **AC-42** WHILE the repository has no clone, the tour page shall disable "Generate" and "Regenerate".
  [Verify: unit]
- **AC-43** IF `POST /repos/:id/onboarding/generate` arrives for a repository without a clone, THEN the API shall
  respond 409 with the code `clone_missing` and make no LLM call. [Verify: integration]
- **AC-44** WHILE the "Clone in progress" card is shown, the client shall
  re-fetch the tour state every 5 seconds until the clone exists. [Verify: unit]

Section 1: Architecture overview
- **AC-45** The architecture overview shall list the detected stack (languages, frameworks, package manager,
  container services) from the manifests found at the clone root
  (`package.json`, `package-lock.json`, `pnpm-lock.yaml`, `yarn.lock`, `docker-compose*.yml`, `compose*.yml`,
  `.env.example`, `Makefile`, `pyproject.toml`, `requirements.txt`, `go.mod`, `Cargo.toml`). [Verify: unit]
- **AC-46** The architecture overview shall list the top-level folders with their indexed file counts.
  [Verify: unit]
- **AC-47** WHERE an LLM tour exists, the architecture overview shall show its prose, with repo paths rendered as
  inline code chips. [Verify: unit]
- **AC-48** WHERE an LLM tour exists, the architecture overview shall show a diagram of how the main parts connect
  as a Mermaid `flowchart` rendered by the existing `MermaidDiagram` component. [Verify: unit]
- **AC-49** IF the diagram cannot be rendered, THEN the tour page shall hide the diagram and keep the prose.
  [Verify: unit]

Section 2: Critical paths
- **AC-50** The critical paths section shall list up to 8 files
  chosen from the import-graph rank, highest first. [Verify: unit]
- **AC-51** The critical paths section shall show on each row a file icon, the mono path and a reason. [Verify: unit]
- **AC-52** IF the LLM gave no reason for a critical-path row, THEN the row shall show "Imported by N indexed files",
  where N is the file's count of importers in the index. [Verify: unit]
- **AC-53** WHEN the user presses "Open" on a critical-path row, the client shall
  open that file on GitHub at the tour's indexed commit in a new tab, with the URL built by `lib/github-urls.ts`.
  [Verify: unit]

Section 3: How to run locally
- **AC-54** The run section shall list numbered steps, each with a mono command and an optional note, built only
  from the clone's scripts and files: install by the detected package manager, copy of `.env.example` when present,
  container services when a compose file is present, and the dev script when present. [Verify: unit]
- **AC-55** IF a generated run step names a package script that the manifest does not define, THEN the API shall drop
  that step and count it in `droppedItems`. [Verify: unit]
- **AC-56** WHEN the user presses a run step's copy button, the client shall copy that step's command text, without
  its note, to the clipboard and show "Copied" on that button. [Verify: unit]
- **AC-57** IF the clone has no recognised manifest or script, THEN the run section shall show "No run scripts found
  in this repository". [Verify: unit]

Section 4: Guided reading path
- **AC-58** The guided reading path shall list up to 10 files in
  descending import-graph rank, excluding tests, configs, declaration files, migrations and generated folders.
  [Verify: unit]
- **AC-59** The API shall keep the reading path order set by rank; LLM output shall not add, remove or reorder its
  files. [Verify: unit]
- **AC-60** The guided reading path shall show on each step a numbered badge, the mono path and a one-line reason. [Verify: unit]
- **AC-61** IF the LLM gave no reason for a reading-path step, THEN the step shall show "Imported by N indexed files".
  [Verify: unit]
- **AC-62** IF the index has no ranked files, THEN the reading path section shall show "Reading path needs a JS/TS
  index" and the index reason. [Verify: unit]

Section 5: First tasks
- **AC-63** The first tasks section shall list up to 5 tasks proposed by the LLM from the
  facts, each with a title, a one-line description and at least one indexed repo path it touches. [Verify: unit]
- **AC-64** WHILE the tour status is `skeleton`, the first tasks section shall show "First tasks need a generated
  tour" with the "Generate" action. [Verify: unit]

Grounding of LLM output
- **AC-65** IF the LLM output names a repo path that is not in the indexed file set or the clone root listing, THEN the
  API shall drop that path (and the item that depends on it) and count it in `droppedItems`. [Verify: unit]
- **AC-66** The API shall cut the architecture prose to 1,200 characters and every one-line LLM field (reasons, task
  titles and descriptions, run-step notes) to 140 characters before storing the tour. [Verify: unit]

Share link
- **AC-67** WHEN the user presses "Share link", the client shall
  copy this page's URL to the clipboard and show the toast "Link copied". [Verify: unit]

Freshness
- **AC-68** WHILE the stored tour's indexed commit differs from the index's last indexed commit, the tour page shall
  show the notice "The index changed since this tour was generated" with a "Regenerate" action. [Verify: unit]
- **AC-69** The API shall generate a tour only on `POST /repos/:id/onboarding/generate`, never on its own after a
  clone, refresh or re-index. [Verify: integration]
- **AC-70** WHEN the tour page loads while a generation for that repository is running, the client shall show the
  stored tour (or the skeleton when none is stored). [Verify: unit]

Failure display and list limits
- **AC-71** IF a generation fails while a previous tour is stored, THEN the tour page shall keep showing the previous
  tour with an error banner that carries the API's error message. [Verify: unit]
- **AC-72** The API shall cut every LLM list to its section limit (AC-50, AC-58, AC-63) before storing the tour.
  [Verify: unit]
- **AC-73** IF a first task names no repo path that is in the indexed file set, THEN the API shall drop that task and
  count it in `droppedItems`. [Verify: unit]

## Edge cases
- Repository above the index limit (e.g. 12,450 JS/TS files, 5,000 indexed) → tour built from the indexed subset,
  status `partial` (AC-31), subtitle "Indexed 5,000 of 12,450 JS/TS source files" (AC-35), banner (AC-36).
- Index `status: 'partial'` reported with `degraded: false` (server/INSIGHTS.md) → status `partial` (AC-30).
- Index row missing (never indexed) → `getIndexState` returns `degraded`/`no_data` → `partial` or `skeleton`
  (AC-30) with reason "Not indexed yet".
- Index re-built after the tour (its last indexed commit differs from the tour's) → stale notice with Regenerate
  (AC-68); no automatic regeneration (AC-69).
- Non-JS/TS repository (Python, Go) → zero indexed files → `partial`, reason `no_supported_files` (AC-32); stack and
  run steps still come from manifests (AC-45, AC-54); reading path empty with its message (AC-62).
- Clone missing or in progress → status cards (AC-39, AC-40); generate refused (AC-42, AC-43).
- No LLM key configured or model down → error (AC-23); skeleton when nothing is stored (AC-24); previous tour plus
  error banner when one is stored (AC-71).
- Model returns invalid JSON or schema mismatch → same as model failure (AC-23); one call only (AC-17).
- Model returns a path that does not exist → dropped (AC-65).
- Model returns a run command for a non-existent script → dropped (AC-55).
- Model output runs to the cap → the call stops at the output cap (AC-18) and fails validation (AC-23).
- Double click on "Regenerate" or two tabs → single flight (AC-21, AC-22).
- Page reload during a generation → the stored tour (or skeleton) is shown (AC-70); the running request still
  completes and stores its result (AC-20); the next load shows it.
- Very long paths or prose → cut in code (AC-66); the page wraps mono paths instead of overflowing.
- Repository removed while a generation runs → the stored row is deleted with the repo (`onDelete: cascade`); the
  generation's result is not stored.
- An existing `onboarding` row in the old format (sections incl. `routes_and_apis`) → fails the new contract parse on
  read and is treated as "no stored tour" (D3).

## Design review
Sources analysed: user text (feature brief and technical direction) · two screenshots described by the user (tour
page top, sections 1–4) · code `server/src/db/schema/context.ts:120`, `server/src/prompts/onboarding.system.md`,
`server/src/vendor/shared/contracts/{knowledge,platform}.ts`, `server/src/modules/repo-intel/{types,service,
constants}.ts`, `repo-intel/pipeline/{walk,full,rank}.ts`, `server/src/modules/repos/{service,constants}.ts`,
`server/src/modules/conventions/service.ts`, `client/src/vendor/ui/nav.ts`, `client/src/components/app-shell/
helpers.ts`, `client/src/components/mermaid-diagram/MermaidDiagram.tsx`, `client/src/lib/github-urls.ts`,
`client/messages/en/{onboarding,shell}.json`, `e2e/specs/06-onboarding.flow.json`. No Figma file; no
`designs/SPEC-03/` folder. devdigest-mcp `get_conventions`: 2 accepted rules (JSDoc, `as const`), neither changes
scope; no PR named, so no findings or blast radius read.

Frames: one frame, the tour page. Route `/repos/:repoId/onboarding`; container: full page in the app shell (AC-2);
entry point: sidebar item under WORKSPACE (AC-1); no tabs; left anchor list (AC-7).

- Gaps in the designs:
  - First tasks section not shown → AC-63, AC-64, AC-73 (D16).
  - "Generated from index of 12,450 files" would misreport a bounded index: the walk keeps the first 5,000 files
    (`walk.ts`, `MAX_INDEXED_FILES`) and still writes `status: 'full'` (`pipeline/full.ts:253`) → replaced by
    "Indexed X of Y JS/TS source files" (AC-35) and AC-31.
  - States not drawn: no stored tour, generating, partial, skeleton, clone missing, clone in progress, non-JS repo →
    AC-24, AC-22, AC-36, AC-39–AC-44, AC-62, AC-64.
  - "Open", "Share link", "last refreshed" semantics not defined → AC-53, AC-67, AC-38, AC-68 (D17, D18, D20).
  - The design's "Regenerate" needs a first-time label → "Generate" (AC-16).
- Module interaction:
  - client → server: `GET /repos/:id/onboarding` (no LLM), `POST /repos/:id/onboarding/generate` (one LLM call),
    `POST /repos/:id/refresh` (existing, re-clone).
  - server → repo-intel facade (index state incl. stats, top files by rank, importer counts, endpoints) and the
    git clone (manifests, root listing); server → LLM provider via reviewer-core `completeStructured`.
  - Generation is a synchronous POST with single flight per repository (D19). reviewer-core and mcp are unchanged.

```mermaid
flowchart LR
  P["Tour page"] -->|GET, 0 LLM calls| API["server onboarding module"]
  P -->|POST generate| API
  API --> RI["repoIntel facade: index state, rank, edges, endpoints"]
  API --> GIT["clone: manifests, root listing"]
  API -->|1 structured call| LLM["LLM provider (Feature Models: onboarding)"]
  API --> DB[("onboarding table: 1 row per repo")]
  API --> LOG["log: onboarding generated (llmCalls, costUsd)"]
```

- UX improvements:
  - Copy button copies the command without its `# note` (AC-56).
  - Deterministic reason "Imported by N indexed files" when the model gives none (AC-52, AC-61), so the reading
    path is useful without a model.
  - Route clash: `activeKeyFor` maps any path containing `/onboarding` to `onboarding-tour`, which would highlight
    the tour on the add-repository page → AC-4.

## Non-functional requirements
- **NFR-1** WHEN the API serves `GET /repos/:id/onboarding` for a repository of up to 5,000 indexed files, it shall
  respond within 500 ms. [Verify: integration]
- **NFR-2** Each generation shall send at most one LLM request (AC-17, AC-26).
- **NFR-3** Each generation's LLM input shall stay within the fact budget (AC-19) and its output within the output
  cap (AC-18).
- **NFR-4** The tour page shall meet WCAG 2.1 AA for keyboard access: every card header, "Open", copy, "Generate",
  "Regenerate", "Resync" and "Share link" control is reachable by Tab and operable by Enter or Space, and each icon
  button has an accessible name. [Verify: unit, manual]
- **NFR-5** Observability: one `onboarding generated` log line per generation (AC-25–AC-28).
- **NFR-6** Security: repository ownership check on both endpoints (AC-14); no raw HTML rendered from model output
  (Untrusted inputs).

## Inputs and provenance
| Input | Source | Deterministic or generated | Notes |
|---|---|---|---|
| Index status, indexed count, bounded count, JS/TS file count | `repo_index_state` (status, files_indexed, stats) via repo-intel | deterministic | `IndexState` does not expose `stats` today (D5) |
| File rank, top files | `file_rank` via `getTopFilesByRank` | deterministic | PageRank only, hotness 0 (D6) |
| Importer counts | `file_edges` | deterministic | for "Imported by N" |
| HTTP endpoints | `file_facts.endpoints` | deterministic | JS/TS only |
| Stack, scripts, compose services, `.env.example` | manifest files in the clone root | deterministic | file set: AC-45 (D24) |
| Top-level folders | clone root listing + indexed paths | deterministic | |
| Clone state | `repos.clone_path` + queued/running `clone` job | deterministic | |
| Architecture prose, diagram, reasons, first tasks | LLM via reviewer-core `completeStructured` | generated | absent when the model fails |
| Provider, model | Settings → Feature Models, feature `onboarding` | deterministic | existing setting |
| Tokens, cost | LLM provider response | deterministic (reported) | `costUsd` may be null (AC-27) |

## Untrusted inputs
- **Repository content** (manifests, script names, paths, README text if read) is untrusted: it goes to the model
  only inside `<untrusted>` blocks, with the instruction that it is data; it is never used as instructions or tool
  arguments.
- **Model output** is untrusted: parsed with a Zod schema that has types only; counts and lengths are enforced in a
  domain function (AC-66, server/INSIGHTS.md); every path is checked against the index or clone listing (AC-65);
  every run command against the manifest's scripts (AC-55).
- **Rendering:** prose is rendered as Markdown without raw HTML; paths are shown as text chips; diagrams go through
  `MermaidDiagram`, which validates with `mermaid.parse` and runs with `securityLevel: "strict"`
  (`MermaidDiagram.tsx:37`); outbound links are built by `lib/github-urls.ts`, never taken from model output.
- **Copied commands** come from the stored tour, which only contains commands built from the manifest (AC-54,
  AC-55); the page never runs them.
- **Request input:** `:id` is a UUID validated by Zod; both endpoints check the repository belongs to the caller's
  workspace (AC-14); the POST takes no body (`.nullish()` per server/INSIGHTS.md).

## Decisions
- **D1 Audience and scope (answered by the user).** New developer of one repository; one tour per repository, built
  on demand, latest kept, read-only; not used by reviews.
- **D2 Large repository (answered by the user).** Build from the indexed subset, label `partial` with "X of Y" whatever
  the index says, cap LLM input at a fixed fact budget (AC-19, AC-31, AC-35).
- **D3 Reuse vs replace.** Reused: the `onboarding` table (one row per repo, `json` + `generated_at`; no migration,
  the new shape lives in `json`), the `onboarding` feature model id and its Settings entry, `getTopFilesByRank` and
  its junk filter, `MermaidDiagram`, `lib/github-urls.ts`, nav key `onboarding-tour` and its label. Replaced: the
  `Onboarding`/`OnboardingSection`/`OnboardingLink` contracts in both `vendor/shared` copies (new `OnboardingTour`
  with typed sections and status), `server/src/prompts/onboarding.system.md` (new five sections, no
  `routes_and_apis`), `client/messages/en/onboarding.json`. Not used: `getCriticalPaths` chains (the page lists
  files, not chains). History: the earlier tour came with the snapshot commit `587c46a`; `e07efea` did not touch it.
- **D4 No clone (answered by the user).** Page always opens; status card without clone, Generate disabled; skeleton
  plus named status for partial or no-supported-files index (AC-39–AC-44, AC-32).
- **D5 Index stats.** The tour needs `stats.bounded` and `stats.totalCandidates`, which `IndexState` does not carry.
  The repo-intel facade gains a read of these numbers through its `index.ts` public API; the indexer itself does not
  change (Non-goal).
- **D6 Ranking (answered by the user).** Reading path and critical paths use PageRank rank only; the page says so
  (AC-37).
- **D7 Module split.** Cross-module spec. server: new module `modules/onboarding/` (routes, service, domain for
  status, grounding and limits, repository over the `onboarding` table); contract in both `vendor/shared` copies.
  client: route `app/repos/[repoId]/onboarding/page.tsx` rendering `OnboardingTourView` from `_components/`, data
  hooks in `lib/hooks/onboarding.ts`, nav item in `vendor/ui/nav.ts`, `activeKeyFor` fix (AC-4), messages in
  `messages/en/onboarding.json`. reviewer-core: no change (the existing `completeStructured` with `maxTokens`).
- **D8 Observability.** Same log pattern as `conventions/service.ts:184` (`provider, model, tokensIn, tokensOut,
  costUsd`), plus `llmCalls`, `tourStatus`, `droppedItems`, `durationMs` (AC-25).
- **D9 Errors.** Model failures use `ExternalServiceError` with provider and model, as conventions does; clone
  missing uses `AppError` code `clone_missing` (AC-43).
- **D10 e2e flow.** A new flow `e2e/specs/13-onboarding-tour.flow.json` covers AC-2 and AC-8 against the skeleton
  (e2e runs without an LLM); `06-onboarding.flow.json` stays as is.
- **D11 Manual checks.** AC-9 (scroll-spy highlight) is manual because the active section depends on real layout
  and scrolling; NFR-4 is partly manual for screen-reader output. The quality of the LLM prose is judged in the
  demo, not by an AC.
- **D12 Interpretation of the no-clone answer.** "Resync" appears only on the "Clone missing" card; the "Clone in
  progress" card re-fetches the state instead (AC-40, AC-44), so a running clone is not queued twice.
- **D13 Copy text.** A run step stores the command and its note separately; copy takes the command only (AC-56).
- **D14 One-line field limit.** The 140-character limit for "each reason" applies to every one-line LLM field:
  reasons, task titles and descriptions, run-step notes (AC-66).
- **D15 Out-of-order AC numbers.** AC-71–AC-73 were added in round 3 and kept at the end so earlier references stay
  valid; they belong to Generating (AC-71) and Grounding (AC-72, AC-73).
- **D16 First tasks (answered by the user).** Proposed by the LLM from the facts; each must touch at least one
  indexed path, otherwise it is dropped (AC-63, AC-73). No GitHub issues integration.
- **D17 Open (answered by the user).** Opens the file on GitHub at the tour's indexed commit in a new tab, URL from
  `lib/github-urls.ts` (AC-53).
- **D18 Share link (answered by the user).** Copies this page's URL with a "Link copied" toast; no public link
  (AC-67).
- **D19 Run mode and single flight (answered by the user).** Synchronous POST; a second request for the same
  repository joins the running generation and gets its result, one LLM call; a page reload shows the stored tour
  (AC-21, AC-70). The single-flight state is one instance per `Container` (server/INSIGHTS.md, intent single-flight).
- **D20 Freshness (answered by the user).** Per repository on the default branch at the last indexed commit (AC-15);
  "Generated <relative time>" (AC-38); stale notice when the indexed commit changed (AC-68); never automatic
  (AC-69).
- **D21 Diagram (answered by the user).** Mermaid `flowchart` via `MermaidDiagram`, hidden when invalid (AC-48,
  AC-49).
- **D22 Budgets (answered by the user).** Output cap 4,000 tokens, timeout 180 s, fact budget 12,000 input tokens,
  GET within 500 ms (AC-18, AC-19, NFR-1).
- **D23 Counts and lengths (answered by the user).** 8 critical paths, 10 reading-path steps, 5 first tasks; prose up
  to 1,200 characters, one-line fields up to 140 (AC-50, AC-58, AC-63, AC-66, AC-72).
- **D24 Failure, polling, manifests (answered by the user).** A failed regeneration keeps the previous tour with an
  error banner (AC-23, AC-71); the clone-in-progress card re-fetches every 5 s (AC-44); manifests are the JS/TS set
  plus `pyproject.toml`, `requirements.txt`, `go.mod`, `Cargo.toml` (AC-45).

## Open questions
None.
