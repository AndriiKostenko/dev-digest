# Spec: PR Brief (Overview tab)
Spec ID: SPEC-04
Status: implemented
Supersedes: none

## Problem and user
A reviewer opens someone else's pull request "cold": they do not know why the change exists, what is risky in it,
or which file to read first. DevDigest already computes part of the answer, but on separate cards and tabs: the
derived Intent (`GET /pulls/:id/intent`, `IntentCard`), the Blast radius (`GET /pulls/:id/blast`,
`BlastRadiusCard`) and the Smart Diff role groups (`GET /pulls/:id/smart-diff`, Files changed tab). Nothing says
"these are the risks" or "start reading at `file:line`", so the reviewer still reads the whole diff top to bottom to
find where to look.

The feature adds one **PR Brief** block to the PR page's Overview tab. One structured model call turns facts the
server already has (intent, blast-radius summary, diff stats, Smart Diff roles, hunk headers, PR description,
attached specs) into a short summary, Risk areas and a Review focus list. The server drops every item that points
at a file outside the PR and its blast-radius map. The brief is cached per PR with the head SHA it was built for.

## Goals / Non-goals
- Goal (P1): the Overview tab shows a PR Brief block with a summary, Risk areas and Review focus, next to the live
  Intent and Blast radius cards.
- Goal (P1): each generation makes exactly one structured model call, on precomputed facts only; it never reads
  diff hunk bodies.
- Goal (P1): every file a brief names is a file of the PR or of its blast-radius map (server-side post-validation).
- Goal (P1): a generated brief is cached; a reload shows it without a model call; a refresh button regenerates it.
- Goal (P1): a click on a Review focus item opens Files changed on that file.
- Goal (P1): the brief says which inputs were missing or cut, and still generates when intent or blast radius is
  absent.
- Non-goal (P3): the verdict + PR score banner above the summary (design 1 top card; `VerdictBanner` exists only on
  the Agent runs tab). P1 shows the summary in that slot without verdict, findings count, score or cost.
- Non-goal (P3): expandable risk explanations (the chevron on each risk in design 1). P1 stores `explanation` but
  does not show it.
- Non-goal: "Prior PRs touching these files" (design 1, Blast radius card footer). `history` is removed from the
  `PrBrief` contract (answered by the user, Q4).
- Non-goal: deriving the intent or reindexing the repository from the brief. A missing intent or a degraded index
  is reported, not fixed (a second model call would break the one-call rule).
- Non-goal: fetching anything from GitHub during brief generation (answered by the user, Q3).
- Non-goal: line ranges on risk file refs (`file:12-18` in design 1). P1 risk refs are file paths (default accepted
  by the user, Q8).
- Non-goal: scrolling to or highlighting the exact line on Files changed; P1 opens and scrolls to the file.
- Non-goal: an mcp tool for the brief; changes to the Intent or Blast radius cards beyond their placement.
- Non-goal: using the brief inside review prompts.

## User stories
- As a reviewer, I want a Generate brief button on the Overview tab while no brief exists, so that I can ask for one
  when I need it.
- As a reviewer, I want a short summary of what the PR does and why, next to its Intent and Blast radius, so that I
  understand the change before I read code.
- As a reviewer, I want Risk areas with a title, a file and a severity colour, so that I know what can break.
- As a reviewer, I want a Review focus list of `file:line — reason` in reading order, and a click that opens the
  file on Files changed, so that I start reading where it matters.
- As a reviewer, I want the brief to appear at once after a reload, so that I do not wait or pay for it again.
- As a reviewer, I want a refresh button, so that I can regenerate the brief after the PR changed.
- As a reviewer, I want the brief to say which data it was built without, so that I know how far to trust it.

## Acceptance criteria (EARS)

Layout and entry point (PR page `/repos/<repoId>/pulls/<number>`, Overview tab = no `tab` param or `?tab=overview`)
- **AC-1** WHILE the Overview tab is active, the PR page shall show a "PR brief" section label above a full-width
  summary card, then a two-column grid with the Intent card on the left and the Blast radius card on the right, then
  a full-width Review focus card, then the existing Description section (design 1). [Verify: unit]
- **AC-2** WHILE the Overview tab is active and a brief exists, the PR page shall show the Risk areas block in the
  left column, directly below the Intent content and inside the same card frame (design 1). [Verify: unit]
- **AC-3** The Intent card and the Blast radius card shall keep loading their data from `GET /pulls/:id/intent` and
  `GET /pulls/:id/blast` and keep their current states, whether or not a brief exists. [Verify: unit]
- **AC-4** WHILE `GET /pulls/:id/brief` returns `brief: null`, the summary card shall show the text "No brief yet"
  and a primary "Generate brief" button, and the Risk areas block and Review focus card shall not render.
  [Verify: unit, e2e]
- **AC-5** WHILE `GET /pulls/:id/brief` is loading, the summary card shall show a skeleton and no Generate brief
  button. [Verify: unit]
- **AC-6** IF `GET /pulls/:id/brief` fails, THEN the summary card shall show the error "Couldn't load the PR brief"
  with a Retry button that refetches it, and the Intent and Blast radius cards shall still render. [Verify: unit]

Generate and refresh
- **AC-7** WHEN the user clicks Generate brief, the client shall send `POST /pulls/:id/brief` once. [Verify: unit]
- **AC-8** WHILE a `POST /pulls/:id/brief` from this page is pending, the Generate brief and refresh buttons shall be
  disabled and the summary card shall show "Generating brief…". [Verify: unit]
- **AC-9** WHEN `POST /pulls/:id/brief` succeeds, the PR page shall show the returned brief without a page reload.
  [Verify: unit]
- **AC-10** WHILE a brief is shown, the summary card shall show an icon button with the accessible name
  "Regenerate brief" that sends `POST /pulls/:id/brief`. [Verify: unit]
- **AC-11** IF `POST /pulls/:id/brief` fails, THEN the client shall show an error toast with the API error message
  and keep showing the previous brief, or the Generate brief button when there was none. [Verify: unit]

Brief content in the UI
- **AC-12** WHILE a brief is shown, the summary card shall show the brief `summary` as plain text. [Verify: unit]
- **AC-13** WHILE a brief is shown, the summary card shall show "Generated by <model> · <relative time>" from the
  brief's `model` and `generated_at`. [Verify: unit]
- **AC-14** WHILE a brief has at least one input with status `missing` or `truncated`, the summary card shall list
  each such input as "<input label>: <status> — <reason>" under the heading "Built without full data".
  [Verify: unit, e2e]
- **AC-15** WHILE a brief is shown, the Risk areas block shall show one row per risk with the risk title, its first
  file ref, and a severity icon coloured red for `high`, amber for `medium` and blue for `low`. [Verify: unit]
- **AC-16** WHILE a brief has zero risks, the Risk areas block shall show "No notable risks flagged." (existing key
  `brief.noRisks`). [Verify: unit]
- **AC-17** WHILE a brief is shown, the Review focus card shall show the heading "Review focus — read these first"
  with the item count, and one row per item as `<file>:<line> — <reason>` in the order the API returned.
  [Verify: unit, e2e]
- **AC-18** WHILE a brief has zero Review focus items, the Review focus card shall show "No review focus items for
  this PR." [Verify: unit]
- **AC-19** WHILE the brief's `head_sha` differs from the PR's current head SHA, the summary card shall show a
  "Stale" badge with "generated for <7-char sha>, head is <7-char sha>", as the Intent card does. [Verify: unit]

Navigation from the brief to Files changed
- **AC-20** WHEN the user activates a Review focus item whose file is a changed file of the PR, the PR page shall
  navigate to `?tab=diff&file=<url-encoded path>` with a history push, so that browser Back returns to Overview.
  [Verify: unit, e2e]
- **AC-21** WHEN the user activates a Risk areas file ref that is a changed file of the PR, the PR page shall
  navigate as in AC-20. [Verify: unit]
- **AC-22** WHEN the Files changed tab opens with a `file` param that matches a changed file, the tab shall expand
  that file's role group and file card, scroll the file card into view, and outline it with the focus colour
  (design 4). [Verify: unit, e2e]
- **AC-23** IF the `file` param matches no changed file, THEN the Files changed tab shall render as without the
  param. [Verify: unit]
- **AC-24** WHILE a Review focus item or risk ref names a blast-radius caller file that is not a changed file, the
  brief shall render it as a link to the file on GitHub at the PR head SHA (with `#L<line>` for focus items),
  opening in a new tab, using `githubBlobUrl`. [Verify: unit]
- **AC-25** IF the repository's `owner/name` is not loaded, THEN the brief shall render a non-changed file as plain
  text without a link. [Verify: unit]
- **AC-26** The brief shall make each Review focus item and risk file ref reachable with Tab and activatable with
  Enter. [Verify: unit]

API: read
- **AC-27** WHEN `GET /pulls/:id/brief` is called for a PR of the workspace, the API shall return
  `{ brief, stale, current_head_sha }` from `pr_brief` with no model call, where `brief` is `null` when no row
  exists. [Verify: integration]
- **AC-28** IF the PR is not in the caller's workspace, THEN the API shall return 404 for both `GET` and
  `POST /pulls/:id/brief`.
  [Verify: integration]
- **AC-29** IF the stored `pr_brief.json` does not parse with the current `PrBrief` schema, THEN the API shall return
  `brief: null` from `GET`. [Verify: integration]

API: generate
- **AC-30** WHEN `POST /pulls/:id/brief` is called, the API shall resolve the model from the workspace's
  `risk_brief` feature setting (`resolveFeatureModel`). [Verify: unit]
- **AC-31** WHEN `POST /pulls/:id/brief` is called, the API shall make exactly one `completeStructured` call with
  output schema `{ summary, risks[], review_focus[] }` and at most one repair attempt. [Verify: unit, integration]
- **AC-32** The brief prompt shall contain no line of any diff hunk body; it shall contain only the inputs listed in
  "Inputs and provenance". [Verify: unit]
- **AC-33** WHEN the rendered facts message exceeds 8,000 tokens (server tokenizer), the API shall cut inputs in the
  order of D5 until it fits, and mark each cut input `truncated` with what was cut. [Verify: unit]
- **AC-34** IF the PR has no stored intent, THEN the API shall generate the brief without it and record the input
  `intent` as `missing` with reason "not derived yet". [Verify: unit, integration]
- **AC-35** IF the blast radius is `degraded` or has no changed symbols, THEN the API shall generate the brief and
  record the input `blast` as `missing` (no symbols) or `truncated` (degraded) with the degraded reason.
  [Verify: unit]
- **AC-36** IF no Project Context document is attached to any enabled agent of the workspace, or none is readable,
  THEN the API shall record the input `specs` as `missing` with the reason. [Verify: unit]
- **AC-37** WHEN the model returns a Review focus item, the API shall keep it only if its file is a changed file and
  its line lies in a new-side range of that file's hunk headers, or its file and line equal a blast-radius caller's
  file and line; otherwise it shall drop the item. [Verify: unit]
- **AC-38** WHEN the model returns a risk, the API shall keep only the file refs that are changed files or
  blast-radius caller files, and drop the risk when none is left. [Verify: unit]
- **AC-39** WHEN the API validates a model output, the API shall record the number of dropped risks and dropped Review
  focus items in the brief. [Verify: unit]
- **AC-40** WHEN the API stores a brief, the API shall cap its text and item counts by D6 in code. [Verify: unit]
- **AC-41** WHEN generation succeeds, the API shall upsert `pr_brief` for the PR with the brief JSON, including
  `head_sha` (the PR's head SHA at generation), and return `{ brief, stale: false, current_head_sha }`.
  [Verify: integration]
- **AC-42** IF the model call fails or returns no valid answer after the repair attempt, THEN the API shall return
  502 with "The brief model (<provider>/<model>) did not return a valid answer. Try again or pick another model in
  Settings → Feature Models." and leave the stored brief unchanged. [Verify: unit, integration]
- **AC-43** IF the model call has not returned within 60 s, THEN the API shall abort it and respond as in AC-42.
  [Verify: unit]
- **AC-44** WHILE a generation for a PR is running, WHEN another `POST /pulls/:id/brief` for the same PR arrives, the
  API shall return the result of the running generation without a second model call. [Verify: unit]
- **AC-45** WHEN a generation finishes, the API shall write one log line with PR id, provider, model, tokens in and
  out, cost, attempts, duration, input statuses and dropped counts, and no prompt or output text. [Verify: unit]

## Edge cases
- Brief exists, PR got new commits → GET returns it with `stale: true`; AC-19 badge; refresh regenerates (AC-10).
- Double click on Generate brief → button disabled while pending (AC-8); a second request from another tab joins
  the running one (AC-44).
- Reload while generating → GET returns the previous brief or `null`; the running generation still stores its
  result; the next GET shows it.
- Intent missing → AC-34; intent stale (derived for an older head) → used, input `intent` marked `truncated` with
  reason "derived for an older head" (D4).
- Blast index degraded or empty → AC-35. Repo never indexed → `missing`, reason `no_data`.
- No PR description → input `description` `empty`; brief still generates.
- PR with zero changed files in `pr_files` → input `files` `empty`; Review focus can only hold blast caller lines;
  brief still generates.
- File with no patch (binary, or GitHub omitted the patch) → no new-side ranges; focus items on it are dropped
  (AC-37); risk refs on it are kept (AC-38).
- Deleted file → hunk new side is empty; focus items on it are dropped; risk refs kept.
- Model returns a path with `:line` or `:a-b` suffix in a risk ref, or a leading `./` → normalised before matching
  (D7).
- Model invents a path or line → item dropped (AC-37, AC-38) and counted (AC-39).
- Every item dropped → AC-16 / AC-18 empty texts; the dropped counts are visible in the API response.
- Very long PR (hundreds of files) → AC-33 cut order; validation still runs against the full file list.
- Stored JSON from an older contract → AC-29, the Generate brief button shows.
- Missing provider key for the `risk_brief` model → POST fails with the provider's configuration error message;
  AC-11 toast.
- `file` param with a path not in the PR (old link, typo) → AC-23.
- Smart Diff not loaded or failed on Files changed → the tab shows Original order (existing D7 of M4); AC-22 still
  expands and scrolls to the file card.

## Design review
Sources analysed: user text (homework brief) · screenshots `1.png` (Overview with brief), `2.png` (Files changed
after a focus click), `3.png` (Risk areas and Review focus marked), `4.png` (Files changed with the focused file
outlined), `5.png` (verdict banner marked) from the brief's images folder · code
`client/src/app/repos/[repoId]/pulls/[number]/page.tsx`, `_components/OverviewTab/OverviewTab.tsx`,
`_components/DiffTab/DiffTab.tsx`, `DiffTab/constants.ts`, `client/src/components/diff-viewer/FileCard/FileCard.tsx`,
`client/messages/en/brief.json`, `server/src/modules/{intent,blast,smart-diff,project-context,settings,onboarding}`,
`server/src/db/schema/reviews.ts`, `server/src/vendor/shared/contracts/{brief,platform}.ts`,
`reviewer-core/src/intent/{prompt,classify}.ts`. No Figma. No `docs/specs/designs/SPEC-04/` folder.

Routes, containers and tabs: everything lives on the PR page route `/repos/[repoId]/pulls/[number]` (full page in
the app shell), tab set `overview | findings | diff` selected by `?tab` (`page.tsx`: `search.get("tab") ??
"overview"`, `router.replace`). The brief is part of the Overview tab, not a modal or drawer. The focus click lands
on the Files changed tab (`tab=diff`).

- Gaps in the designs:
  - What design 1 shows but the code does not have: the summary card, Risk areas, Review focus, the refresh icon;
    the verdict/score/cost banner (P3, Non-goals); "Prior PRs" (Non-goal); risk refs with line ranges (Non-goal).
  - Not shown: no-brief state, loading, generating, load error, generate error, stale, missing-data list, zero
    risks, zero focus items, focus item on a file outside the PR → AC-4–AC-6, AC-8, AC-11, AC-14, AC-16, AC-18,
    AC-19, AC-24.
  - Today the Files changed tab has no way to open a given file: role groups `docs` and `boilerplate` start closed
    (`DiffTab/constants.ts:12-16`) and `FileCard` keeps its own open state → AC-22, AC-23.
  - Design 1 puts Risk areas inside the Intent card; the Intent card has its own empty and error states → AC-2 keeps
    Risk areas visible whatever the Intent card shows.
- Module interaction:
  - client → server: `GET /pulls/:id/brief` (cache read) and `POST /pulls/:id/brief` (sync generation, returns the
    brief). The Intent and Blast cards keep their own endpoints (AC-3).
  - server brief module → intent (stored record, no derivation), blast (service, reads the repo index), smart-diff
    (role groups, finding lines), project-context (attached paths of enabled agents, read from the default-branch
    clone), pulls (`pr_files` with patches, PR body, head SHA), settings (`risk_brief` model). No GitHub call.
  - server → reviewer-core: prompt builder and the structured call, like `classifyIntent` (D2).
  - `pr_files` are synced only by `GET /pulls/:id` (server INSIGHTS); the PR page calls it before the Overview
    renders.
  - Slow side: the model call is the only slow step; AC-43 bounds it.
- UX improvements:
  - Accepted: Back after a focus click returns to Overview (AC-20); keyboard access (AC-26); a "Built without full
    data" list instead of a silent partial brief (AC-14); GitHub link for blast caller files outside the PR (AC-24).
  - Accepted: risk file refs navigate like focus items (AC-21).

## Non-functional requirements
- **Input budget:** the facts message is at most 8,000 tokens by the server tokenizer (AC-33); the system prompt is
  not counted.
- **Output:** `maxTokens` 2,000 per model call; one repair attempt (AC-31).
- **Latency:** the model call is aborted after 60 s (AC-43). `GET /pulls/:id/brief` makes no model or GitHub call
  (AC-27).
- **Cost:** one structured call per generation, none on read (AC-27, AC-31, AC-44); tokens and cost logged (AC-45).
- **Security:** workspace-scoped (AC-28); untrusted inputs as in "Untrusted inputs".
- **Accessibility:** focus items and refs keyboard-operable (AC-26); the refresh icon button has an accessible name
  (AC-10); severity is shown by icon shape and colour, and the severity word is in the icon's accessible name.
- **Observability:** AC-45.

## Inputs and provenance
| Input | Source | Deterministic or generated | Notes |
|---|---|---|---|
| PR title, description | `pull_requests.title`, `pull_requests.body` | deterministic | DB copy, no GitHub fetch (Q3); description clipped by the budget |
| Head SHA | `pull_requests.head_sha` | deterministic | stored in the brief; compared on read for `stale` |
| Changed files: path, additions, deletions | `pr_files` | deterministic | full list used for validation even when the prompt list is cut |
| Hunk headers (`@@ -a,b +c,d @@ context`) | `pr_files.patch` via `hunkHeadersFromPatch` (reviewer-core) | deterministic | headers only, never body lines (AC-32); give the new-side ranges for AC-37 |
| Smart Diff role per file, finding lines | smart-diff module (`buildSmartDiff`, latest findings per agent) | deterministic | finding lines are hints for Review focus |
| Intent: summary, in/out of scope, confidence, missing context | `pr_intent` (stored record) | generated earlier (intent model) | not derived here (AC-34) |
| Linked issue(s) | `pr_intent.sources` entries of kind `linked_issue` (ref + status only) | deterministic | issue text is not stored and not fetched (Q3) |
| Blast radius: summary, changed symbols, callers (file, line), endpoints, crons, degraded reason | blast module (`BlastService.get`, repo index) | deterministic | caller files/lines are the second allowed set for AC-37/AC-38 |
| Attached specs | Project Context paths attached to the workspace's enabled agents and their enabled skills, read from the default-branch clone | deterministic | union, deduplicated, per-document 100 KB limit as in reviews (Q1) |
| Summary, risks, review focus | `risk_brief` model via reviewer-core | generated | validated and capped by the server (AC-37–AC-40) |
| Input statuses, dropped counts, model, tokens | brief service | deterministic | stored in `pr_brief.json` |

## Untrusted inputs
- PR title and description, intent text (model output from PR text), linked-issue refs, spec documents (repo
  content), file paths and hunk-header context lines (repo content): all are passed to the model as data inside
  `wrapUntrusted` sections, with an instruction that their text is never an instruction. They are clipped by the
  budget (AC-33).
- Model output is untrusted: parsed with the Zod output schema; every file and line checked against the server's
  own sets (AC-37, AC-38); text capped in code (AC-40). Nothing in the output selects files to read, URLs to call
  or tools to run.
- UI: summary, risk titles and reasons render as plain React text, never Markdown or HTML. Links are built only from
  validated paths: in-app `?tab=diff&file=` (path URL-encoded) or `githubBlobUrl(repoFullName, headSha, path, line)`.
- `file` query param on Files changed: matched against the PR's file list only (AC-23); never used to build a
  request.
- No secrets enter the prompt; the API key stays server-side.

## Decisions
- **D1 Contract (answered by the user, Q4).** In both `server/src/vendor/shared/contracts/brief.ts` and
  `client/src/vendor/shared/contracts/brief.ts` (kept byte-identical):
  - `PrBrief` becomes `{ head_sha, generated_at, provider, model, summary, risks: Risk[], review_focus:
    ReviewFocusItem[], inputs: BriefInput[], dropped: { risks, review_focus } }`. `intent`, `blast` and `history`
    are removed from `PrBrief`; the `Intent`, `BlastRadius`, `Risk` and Smart Diff schemas stay.
  - `ReviewFocusItem = { file: string, line: int ≥ 1, reason: string }`.
  - `BriefInputKind = intent | linked_issue | blast | files | smart_diff | description | specs`;
    `BriefInput = { kind, status: used | truncated | missing | empty, reason?: string, tokens?: int }`.
  - `BriefGeneration` (model output, types only, no length limits, per server INSIGHTS) =
    `{ summary, risks: Risk[], review_focus: ReviewFocusItem[] }`.
  - `PrBriefResponse = { brief: PrBrief | null, stale: boolean, current_head_sha: string }`.
  - `PrHistory`/`PrHistoryItem` may be deleted if nothing imports them; `brief.json` `block.history`,
    `noHistory`, `overlap` stay unused or are removed with them.
- **D2 Module boundaries.** New server module `server/src/modules/brief/` (routes, service, domain, ports,
  repository, module) following onion-architecture and the `intent` module's shape. Prompt building and the
  structured call live in reviewer-core `src/brief/` (like `src/intent/`), because review logic belongs there
  (server CLAUDE.md). The service reads other modules only through their `index.ts` ports. The single-flight map
  makes the service one instance per Container (server INSIGHTS).
- **D3 Routes.** `GET /pulls/:id/brief` → `PrBriefResponse` (200); `POST /pulls/:id/brief` (no body; schema
  `.nullish()` per server INSIGHTS) → `PrBriefResponse` (200); errors 404 / 502 via `AppError`.
- **D4 Inputs (answered by the user, Q1–Q3).** Specs = union of attached paths of the workspace's enabled agents
  (agent paths, then enabled linked skills, in agent creation order, deduplicated), read like a review run reads
  them (default-branch clone, 100 KB per document). Linked issue = the intent's `linked_issue` sources only. A stale
  intent is used and marked `truncated` "derived for an older head". No GitHub calls.
- **D5 Budget and cut order (default accepted by the user, Q5).** 8,000 tokens for the rendered facts message,
  server tokenizer. Never cut: PR title, intent summary, blast summary line, file count. Cut in this order until it
  fits: (1) spec documents, dropping whole documents from the end of the list, then clipping the last kept one;
  (2) intent source list and scope lists; (3) PR description, clipped; (4) blast caller list, dropping callers from
  the end, keeping symbol names and counts; (5) changed-file entries with their hunk headers, by role boilerplate,
  docs, tests, wiring, core, and within a role the smallest `additions + deletions` first.
- **D6 Output caps in code (default accepted by the user, Q6).** summary ≤ 600 chars; risks ≤ 8; risk `kind`
  ≤ 40 chars, `title` ≤ 120, `explanation` ≤ 400, `file_refs` ≤ 5; review_focus ≤ 10 items; `reason` ≤ 200 chars.
  Items beyond a count cap are cut in model order (not counted as dropped); text is clipped with "…".
- **D7 Validation.** Allowed files = `pr_files` paths ∪ blast caller files. Paths are compared after trimming
  whitespace and a leading `./` or `/`; a risk ref's trailing `:<n>` or `:<n>-<m>` is stripped. New-side range of a
  hunk `+c,d` is `c … c+d−1` (`d` omitted = 1, `d` = 0 = empty). Review focus order is the model's order after
  dropping.
- **D8 Cache and staleness (default accepted by the user, Q7).** One row per PR in the existing `pr_brief (pr_id PK,
  json jsonb)` table; no migration. GET never regenerates; `stale = brief.head_sha ≠ pull_requests.head_sha`. POST
  always regenerates (Generate and refresh are the same request).
- **D9 Model and failure (default accepted by the user, Q9).** Model from Settings feature `risk_brief` (default
  `openai/gpt-4.1`, `contracts/platform.ts`), temperature 0, one repair attempt, 60 s abort, `maxTokens` 2,000
  (root INSIGHTS: no `max_tokens` lets a reasoning model run to its limit). Failure → `ExternalServiceError` (502).
- **D10 Client structure.** Hooks in `client/src/lib/hooks/brief.ts` (`briefKeys.pr(prId)`, `usePrBrief`,
  `useGenerateBrief`); generate errors toast through the global `MutationCache` (client INSIGHTS). Route-owned
  components under `OverviewTab/_components/` (`BriefSummaryCard`, `RiskAreas`, `ReviewFocusCard`). Copy in
  `client/messages/en/brief.json` (next-intl). Contract types imported with `import type` only (client INSIGHTS).
  `page.tsx` passes the `file` param to `DiffTab`; `RoleGroup` and `FileCard` accept a "force open" input.
- **D11 Tests.** Integration tests use `MockLLMProvider` with fixture key `BriefGeneration` and
  `MockSecretsProvider({})` (server INSIGHTS). e2e: new flow `e2e/specs/14-pr-brief.flow.json` on seeded PR #482,
  read-only: the seed inserts a `pr_brief` row for PR #482 with the seeded head SHA and at least one `missing` input;
  the flow checks the summary, a Review focus item and the missing-data list, clicks the focus item, and waits for
  the URL `tab=diff&file=`. Generate and refresh are never clicked in e2e (no model calls).

## Open questions
None.
