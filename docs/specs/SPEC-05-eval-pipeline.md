# Spec: Eval Pipeline (regression set for review agents)
Spec ID: SPEC-05
Status: approved
Supersedes: none

Designs: [docs/specs/designs/SPEC-05/](designs/SPEC-05/) (01 FindingCard action, 02 Eval Dashboard, 03 agent eval
runs, 04 compare runs, 05 AgentEditor Evals tab, 06 eval case modal).

## Problem & why
A review agent is a system prompt, a model and a set of linked skills. When a user edits any of them, today they
can only re-run the agent on live PRs and eyeball the findings. Nothing tells them whether the change found fewer
real issues, raised more false alarms, or cited lines that are not in the diff. The Agent Stats tab shows accept
rates on live PRs, but those PRs differ from week to week, so two configurations are never compared on the same
input.

The feature adds a regression set per agent. The user turns findings they already judged (accepted or dismissed)
into eval cases, or writes cases by hand. A case is a frozen diff plus expectations pinned to `file:line` ranges.
The user runs the agent on all of its cases, and code (no model) scores the output: recall over `must_find`
expectations, precision lowered by `must_not_flag` hits and other unexpected findings, and grounding (citation)
validity. Every run records the model, the agent config version, the prompt hash, the skill versions, the dataset
version and the cost, so two runs can be compared side by side.

Why now: the course homework (L06) needs it, and later work (skills, prompt edits, the CI runner) needs a cheap,
repeatable check that an edit did not make the agent worse.

## Goals / Non-goals
- Goal (P1): turn an accepted finding into a `must_find` case, or a dismissed finding into a `must_not_flag` case
  the user explicitly confirms, after previewing and editing it (design 01, 06).
- Goal (P1): create, view, edit and delete an agent's eval cases in a new Evals tab of the agent editor (design 05,
  06).
- Goal (P1): `POST /agents/:id/eval-runs` runs the agent on a frozen snapshot of all its cases, in the background,
  and stores per-case results and run metrics.
- Goal (P1): mechanical scoring by "same file + overlapping line range", in code, with no LLM call.
- Goal (P1): each run shows recall, precision, citation accuracy, the number of invalid citations, cases passed,
  model, agent config version, dataset version, cost and status.
- Goal (P1): run history per agent, and a comparison of two runs (metric deltas, cost delta, config diff including
  the system prompt diff, cases that flipped) (design 03, 04).
- Goal (P1): an Eval Dashboard page from the existing "Eval Dashboard" sidebar item, with one row per agent that has
  cases and a list of recent runs across agents with statuses (design 02).
- Goal (P1): a curated fixture set of at least 8 cases (both expectation kinds, one "expect clean" case), loaded by
  the idempotent seed.
- Goal (P1): `cd server && pnpm verify:l06` checks the pipeline without a model, a network or Docker.
- Non-goal: LLM-as-judge. Explanation or title quality is not scored. If it is ever added, it is a separate metric
  and never part of mechanical recall or precision.
- Non-goal: "Promote v7" (rolling an agent back or forward to a run's config) from design 04.
- Non-goal: the metric trend chart and sparklines (design 02, 03), the 30-day filter and agent switcher (design 03),
  the "Precision dipped" alert banner (design 03), "Run all agents" (design 02).
- Non-goal: running a single case, and "Run on save" (design 05, 06). A run always covers the whole snapshot.
- Non-goal: the Files tab of the case editor (design 06). The review engine reviews diffs only; full file contents
  are not an input. The stored `input_files` column stays unused.
- Non-goal: eval cases owned by a skill (`owner_kind = 'skill'`). Only agents own cases in this spec.
- Non-goal: comparing runs of two different agents.
- Non-goal: cancelling a running eval run from the UI.
- Non-goal: repeated sampling per case or statistical significance. One run = one sample per case.
- Non-goal: changes to the `evals/` lab package and its `pnpm eval:*` commands.
- Non-goal (deliverable, not code): the screenshot of two compared runs and the short video
  (finding → case → run → metrics → prompt change → second run → comparison) are produced by the user for the PR.

## User stories
- US-1: As an agent author, I want to turn an accepted finding into an eval case, so that the agent keeps finding
  that issue after I change it.
- US-2: As an agent author, I want to turn a dismissed finding into a `must_not_flag` case that I confirm, so that a
  false alarm I rejected does not come back.
- US-3: As an agent author, I want to review and edit the diff and the expectations before a case is saved, and edit
  them later, so that the case asserts exactly what I mean.
- US-4: As an agent author, I want to run the agent on a fixed set of cases, so that results do not depend on which
  PRs happen to be open.
- US-5: As an agent author, I want recall, precision, citation accuracy and the number of invalid citations per run,
  so that I see whether the agent got better or worse and how.
- US-6: As an agent author, I want a run history and a side-by-side comparison of two runs, so that I can judge a
  prompt, model or skill change.
- US-7: As an agent author, I want each run to show its model, config version, prompt version, dataset version and
  cost, so that I know exactly what was measured and what it cost.
- US-8: As a team lead, I want an Eval Dashboard across agents with recent runs and their statuses, so that I see
  the health of all agents at a glance.
- US-9: As a course student, I want `pnpm verify:l06` to prove the pipeline works without a model, so that the check
  is free, fast and repeatable.

Traceability: US-1 → AC-1..AC-9 · US-2 → AC-1, AC-3, AC-5, AC-7 · US-3 → AC-4..AC-16 · US-4 → AC-17..AC-30 ·
US-5 → AC-31..AC-45 · US-6 → AC-46..AC-56 · US-7 → AC-24..AC-27, AC-47, AC-52 · US-8 → AC-57..AC-61 ·
US-9 → AC-62..AC-70.

## Definitions
- **Case**: a named, frozen review input of one agent: `input_diff` (unified diff text), optional `input_meta`
  (PR title and body), and a list of expectations.
- **Expectation**: `{ kind: must_find | must_not_flag, file, start_line, end_line }` plus optional informative
  fields (`severity`, `category`, `title`, `note`). `end_line` omitted means `end_line = start_line`.
  Informative fields are shown to the user and never affect scoring.
- **Expect-clean case**: a case with zero expectations. It asserts the agent reports nothing on that diff.
- **Raw findings**: what the agent produced for a case before the grounding gate.
- **Grounded findings**: raw findings that pass the mandatory grounding gate of the review engine (the cited range
  intersects a real hunk of the same file in the case diff). Only grounded findings are scored for recall and
  precision.
- **Invalid citation**: a raw finding dropped by the grounding gate.
- **Overlap**: finding `f` overlaps expectation `e` when the normalised paths are equal and
  `max(f.start, e.start) ≤ min(f.end, e.end)` (inclusive ranges; `f.start/f.end` taken as min/max of the cited
  lines). Path normalisation strips a leading `./`, `a/` or `b/` and nothing else (case-sensitive).

### Scoring rule (per case, deterministic)
1. A grounded finding that overlaps any `must_not_flag` expectation is classified **must_not_flag_hit**.
2. The remaining grounded findings are assigned to `must_find` expectations one-to-one: expectations are taken in
   stored order; each takes the first unassigned overlapping finding, with findings ordered by
   (`file`, `start_line`, `end_line`, `title`). An assigned finding is **true_positive**; its expectation is
   **matched**, otherwise **missed**.
3. A remaining finding that overlaps an already matched `must_find` expectation is **duplicate**.
4. Every other grounded finding is **unexpected**.
5. False positives (FP) = must_not_flag_hit + duplicate + unexpected.
6. Case pass = every `must_find` matched AND FP = 0. (So an expect-clean case passes only with zero grounded
   findings.) Recommended default; see Q1.

### Run metrics (micro-averaged over scored cases)
- `recall` = Σ matched must_find / Σ must_find; `null` when Σ must_find = 0.
- `precision` = Σ true_positive / (Σ true_positive + Σ FP); `null` when there are no grounded findings.
- `citation_accuracy` = Σ grounded / Σ raw; `null` when there are no raw findings.
- `invalid_citations` = Σ raw − Σ grounded.
- `cases_passed` / `cases_scored` / `cases_total`; counts of must_not_flag hits, duplicates and unexpected findings.
- Cases with status `error` are excluded from every metric and counted in `cases_errored`.

### Versioning
- **Agent config version** = the agent's `version` at run start (shown as `v7`). It bumps on any config change,
  including name and description, and on skill link changes, but NOT on a skill body edit.
- **Prompt version** = the agent config version plus `prompt_sha256` (hash of the system prompt text), so two runs
  show whether the prompt text actually differs.
- **Config snapshot** (stored on the run): provider, model, system prompt text, `prompt_sha256`, strategy, and the
  linked enabled skills in order as `{ id, name, version, body_sha256 }`. Stored on the run itself, because seeded
  agents have no `agent_versions` v1 row (server INSIGHTS).
- **Dataset version** = a per-agent integer that increases by one on every create, update or delete of one of the
  agent's cases, plus `dataset_hash` = a hash of the canonical snapshot content (case ids, diffs, meta,
  expectations). Two runs ran on the same dataset iff their `dataset_hash` is equal.
- **Snapshot** = a copy of every case of the agent (name, diff, meta, expectations) taken when the run starts and
  stored with the run. The run reads only its snapshot.

## Acceptance criteria (EARS)

Verify tags: `unit` = hermetic vitest, `it` = vitest with real Postgres (`*.it.test.ts`), `e2e` = browser flow,
`manual` = checked by hand with a real model and recorded in the PR.

Turn a finding into a case (design 01, 06)
- **AC-1** WHILE a finding card shows its Accept/Dismiss actions and the finding's review belongs to an agent, the
  card shall show a "Turn into eval case" button next to them. [Verify: unit]
- **AC-2** IF the finding is neither accepted nor dismissed, THEN the "Turn into eval case" button shall be disabled
  and expose the hint "Accept or dismiss the finding first" to pointer and screen-reader users. [Verify: unit]
- **AC-3** WHEN the user clicks "Turn into eval case", the client shall request a case draft for that finding and
  open the case editor prefilled with it; the server shall persist nothing at this step. [Verify: unit, it]
- **AC-4** WHEN a draft is built for an accepted finding, the server shall return one `must_find` expectation with
  the finding's file, start line, end line, severity, category and title, the case name derived from the finding
  title (kebab-case, at most 60 chars), and `input_meta` from the PR title and body. [Verify: unit]
- **AC-5** WHEN a draft is built for a dismissed finding, the server shall return one `must_not_flag` expectation
  with the finding's file and range and `requires_confirmation: true`, and the editor shall keep Save disabled until
  the user ticks "I confirm the agent must not flag this location". [Verify: unit]
- **AC-6** WHEN a draft is built, the draft `input_diff` shall be the stored patch of the finding's file only (one
  file header plus its hunks), not the whole PR diff. Recommended default; see Q2. [Verify: unit]
- **AC-7** IF the finding's review has no agent, or the finding's file has no stored patch, THEN the draft request
  shall fail with a 422 whose message names the reason, and the client shall show it in a toast without opening the
  editor. [Verify: unit, it]
- **AC-8** IF the finding's range does not intersect any hunk of the draft diff, THEN the draft shall carry the
  warning `range_outside_diff` and the editor shall show "The finding's lines are not in this diff (the PR may have
  changed since the review). Adjust the diff or the range." [Verify: unit]
- **AC-9** IF an eval case created from the same finding already exists, THEN the draft shall carry its
  `existing_case_id`, and the editor shall offer "Open existing case" instead of Save. [Verify: unit, it]

Case editor and case CRUD (design 05, 06)
- **AC-10** The case editor shall show the agent name, a required Name field, an Input area with "Diff" and
  "PR meta" tabs, an Expected output editor, and Cancel and Save buttons; the diff shall be rendered as plain text.
  [Verify: unit]
- **AC-11** WHILE the expected output is not valid against the expectation contract, the editor shall show
  "invalid JSON" or the first failing field path, and Save shall be disabled. [Verify: unit]
- **AC-12** WHEN the user clicks "Finding skeleton", the editor shall append a `must_find` expectation template
  with the first file of the diff and `start_line: 1`. [Verify: unit]
- **AC-13** WHEN the user saves a valid case, the client shall send it once to the create (new) or update (existing)
  endpoint, close the editor on success, and the case list shall show the saved case. [Verify: unit, it]
- **AC-14** IF a `must_find` expectation's range does not intersect any hunk of the same file in the case diff, THEN
  save shall fail with a 422 naming the expectation index, because the grounding gate would drop any finding there
  and the expectation could never match. [Verify: unit, it]
- **AC-15** IF a `must_find` and a `must_not_flag` expectation of the same case overlap, THEN save shall fail with a
  422 naming both indexes. [Verify: unit]
- **AC-16** WHEN the user deletes a case and confirms the dialog, the server shall delete it, increase the agent's
  dataset version, and leave every past run's snapshot and results unchanged. [Verify: it]

Runs (design 03, 05)
- **AC-17** WHEN the user clicks "Run evals" in the Evals tab, the client shall send `POST /agents/:id/eval-runs`
  once and the server shall answer 202 with the new run in status `running` before any case is executed.
  [Verify: unit, it]
- **AC-18** WHEN a run starts, the server shall copy every case of the agent into the run snapshot and compute
  `dataset_version` and `dataset_hash` in the same transaction that creates the run. [Verify: it]
- **AC-19** WHILE a run is in progress, edits, creations and deletions of the agent's cases shall not change which
  cases the run executes or the inputs and expectations it scores against. [Verify: unit]
- **AC-20** IF the agent has zero cases, THEN `POST /agents/:id/eval-runs` shall return 422 "This agent has no eval
  cases" and create no run. [Verify: unit, it]
- **AC-21** IF an eval run of the same agent is already `running`, THEN `POST /agents/:id/eval-runs` shall return 409
  with the active run id and start nothing. [Verify: it]
- **AC-22** IF the agent's provider has no API key configured, THEN the run shall end `failed` with the configuration
  error as its reason before any case is executed. [Verify: unit]
- **AC-23** For each snapshot case, the server shall invoke the shared review engine with the agent's system prompt,
  model, strategy and enabled linked skill bodies, the parsed case diff and the case PR title/body as the PR
  description, and without memory, project context, repo map, callers or derived intent. [Verify: unit]
- **AC-24** WHEN a run starts, the server shall store the config snapshot (provider, model, system prompt,
  `prompt_sha256`, strategy, agent config version, skills with id, name, version and body hash). [Verify: it]
- **AC-25** WHEN a case finishes, the server shall store its result (raw, grounded and dropped findings, finding
  classifications, expectation outcomes, per-case metrics, pass, cost, duration) before updating run progress.
  [Verify: it]
- **AC-26** WHEN every case has a result, the server shall compute the run metrics from the stored case results,
  store them with total cost and duration, and only then set the terminal status. [Verify: unit, it]
- **AC-27** The run's `cost_usd` shall be the sum of the known per-case costs, and `cost_complete` shall be false
  when at least one case cost is unknown; the UI shall then prefix the cost with "≥". [Verify: unit]
- **AC-28** IF a case fails (model error after the engine's retries, unparsable output, or the 120 s per-case
  deadline), THEN the server shall record that case as `error` with the reason and continue with the next case.
  [Verify: unit]
- **AC-29** WHEN a run ends, its status shall be `completed` if no case errored, `partial` if some but not all cases
  errored, and `failed` if every case errored or the run could not start; the UI shall show "metrics over N of M
  cases" for `partial`. [Verify: unit]
- **AC-30** WHEN the API starts, the server shall mark every eval run still `running` as `failed` with the reason
  "interrupted by server restart". [Verify: it]

Scoring (no LLM)
- **AC-31** The scoring step shall be a pure, deterministic computation over (snapshot case, raw findings, grounded
  findings) and shall make no LLM, network or database call. [Verify: unit]
- **AC-32** WHEN a grounded finding is in the same file as a `must_find` expectation and their line ranges overlap,
  the scorer shall mark that expectation matched and the finding true_positive. [Verify: unit]
- **AC-33** IF a grounded finding is in a different file, or in the same file without line overlap, THEN the scorer
  shall not match it to the expectation. [Verify: unit]
- **AC-34** WHEN a grounded finding overlaps a `must_not_flag` expectation, the scorer shall classify it
  must_not_flag_hit, count it as a false positive, and fail the case. [Verify: unit]
- **AC-35** WHEN two grounded findings overlap the same `must_find` expectation, the scorer shall count one true
  positive and one duplicate. [Verify: unit]
- **AC-36** WHEN a grounded finding overlaps no expectation, the scorer shall count it as unexpected. [Verify: unit]
- **AC-37** WHEN an expect-clean case gets zero grounded findings, the scorer shall pass it; WHEN it gets one or more,
  the scorer shall fail it. [Verify: unit]
- **AC-38** The scorer shall compute run metrics exactly as in *Run metrics*, including `null` for 0/0 ratios; the
  UI shall render `null` as "—", never as 0 % or 100 %. [Verify: unit]
- **AC-39** The scorer shall count each raw finding dropped by the grounding gate as one invalid citation, whether
  or not it would have matched an expectation. [Verify: unit]
- **AC-40** WHEN the same snapshot and the same raw findings are scored twice, the scorer shall return identical
  results. [Verify: unit]
- **AC-41** The grounding gate shall run on every case exactly as in a live review (no trusted full-file kinds), and
  scoring shall never see a finding that the gate dropped as grounded. [Verify: unit]

Run results display (design 03, 05)
- **AC-42** WHILE a run is `running`, the Evals tab shall show it at the top of the history with a "Running k/N"
  progress label and refresh it every 2 s until it reaches a terminal status. [Verify: unit]
- **AC-43** The Evals tab shall show metric cards for the latest `completed` or `partial` run: recall, precision,
  citation accuracy with the invalid-citation count, and cases passed (`17/20`), each with the delta to the previous
  such run as a signed value and an arrow, not by colour alone. [Verify: unit]
- **AC-44** The case list shall show, per case, its name, expectation summary (`1 must_find · 1 must_not_flag` or
  "expect clean"), and its outcome in the latest finished run (passed, failed with "expected X, got Y", error, or
  "not in last run"). [Verify: unit]
- **AC-45** WHEN the user opens a run, the client shall show each case's expectation outcomes and classified findings
  (file:lines, severity, title, classification) and its dropped citations with the drop reason. [Verify: unit]

History and compare (design 03, 04)
- **AC-46** The Evals tab shall list the agent's runs newest first (up to 50) with started at, config version,
  model, dataset version, recall, precision, citation accuracy, invalid citations, cases passed, cost and status.
  [Verify: unit]
- **AC-47** Each history row shall show the run's model, config version, a short prompt hash (8 chars), dataset
  version and cost. [Verify: unit]
- **AC-48** WHILE exactly two `completed` or `partial` runs are selected, the Compare button shall be enabled; it
  shall be disabled otherwise, and running or failed runs shall not be selectable. [Verify: unit]
- **AC-49** WHEN the user compares two runs, the client shall order them older → newer and show recall, precision,
  citation accuracy and cost as `old → new` with a signed delta (design 04). [Verify: unit]
- **AC-50** WHEN two compared runs differ in system prompt, the compare view shall show a line diff of the two
  prompts with removed and added lines marked by text prefix (`-`/`+`) as well as colour. [Verify: unit]
- **AC-51** WHEN two compared runs differ in model, provider, strategy or skills, the compare view shall list each
  difference (skill added, removed, or version changed). [Verify: unit]
- **AC-52** IF the two compared runs have different `dataset_hash`, THEN the compare view shall show the warning
  "Different datasets (v3 vs v5): metric deltas are not directly comparable" above the metrics. [Verify: unit]
- **AC-53** The compare view shall list the cases present in both runs whose pass result changed, as
  `name: passed → failed` or `failed → passed`. [Verify: unit]
- **AC-54** IF the two runs belong to different agents or either is not `completed`/`partial`, THEN the compare
  endpoint shall return 422. [Verify: unit, it]
- **AC-55** The compare view shall show no "Promote" action. [Verify: unit]
- **AC-56** WHEN a compared run is `partial`, the compare view shall say how many cases each run scored. [Verify: unit]

Eval Dashboard (design 02)
- **AC-57** WHEN the user clicks the existing "Eval Dashboard" sidebar item, the app shall open the dashboard page
  and mark that item active. [Verify: unit, e2e]
- **AC-58** The dashboard shall list every agent of the workspace that has at least one case, with name, model,
  case count, and for its latest run the config version, date, cases passed, recall, precision and citation
  accuracy, or "never run". [Verify: unit]
- **AC-59** The dashboard shall list up to 20 most recent eval runs across agents with agent name, started at,
  config version, recall, precision, citation accuracy, cases passed and a status label (`running`, `completed`,
  `partial`, `failed`). [Verify: unit]
- **AC-60** WHEN the user clicks an agent row or a run row, the app shall open that agent's editor on the Evals tab
  (`?tab=evals`). [Verify: unit]
- **AC-61** WHILE no agent has cases, the dashboard shall show "No eval cases yet. Turn a finding into an eval case
  or open an agent's Evals tab." [Verify: unit]

Fixtures, isolation and verification
- **AC-62** `pnpm db:seed` shall ensure at least 8 curated cases for the seeded Security Reviewer agent, including at
  least 5 with `must_find`, at least 2 with `must_not_flag`, and at least 1 expect-clean case; re-seeding shall not
  duplicate or overwrite cases (matched by agent and case name). Recommended default; see Q3. [Verify: unit, it]
- **AC-63** Every `must_find` expectation in the fixture set shall intersect a hunk of its own case diff.
  [Verify: unit]
- **AC-64** No fixture text shall match the secret patterns used by GitHub push protection and common scanners (at
  least: `sk_live_[0-9a-zA-Z]{20,}`, `sk_test_[0-9a-zA-Z]{20,}`, `rk_live_`, `AKIA[0-9A-Z]{16}`,
  `gh[pousr]_[A-Za-z0-9]{36,}`, `xox[bpsa]-`, `-----BEGIN .*PRIVATE KEY-----`, `AIza[0-9A-Za-z_-]{35}`); a "leaked
  key" case shall use a key-shaped value with a non-matching prefix. [Verify: unit]
- **AC-65** An eval run shall not create `agent_runs`, `reviews`, `findings` or `run_traces` rows, so Agent Stats,
  Agent Performance and PR pages are unchanged by eval runs. [Verify: it]
- **AC-66** `server/package.json` shall define `verify:l06`, and `cd server && pnpm verify:l06` shall pass with no
  LLM API key, no network and no Docker. [Verify: manual]
- **AC-67** `verify:l06` shall include a test that fails if the eval contract definitions in the server and client
  copies of the shared contracts differ byte for byte. [Verify: unit]
- **AC-68** `verify:l06` shall include a test that drives a run through the service with a fake LLM held open on the
  first case, edits and deletes a case, releases it, and asserts the results used the original snapshot.
  [Verify: unit]
- **AC-69** `verify:l06` shall include a sensitivity test with a scripted fake LLM keyed on the system prompt:
  baseline → changed prompt → deliberately bad prompt; the bad prompt shall lower recall and the number of passed
  cases versus baseline, and the changed prompt shall change at least one metric. [Verify: unit]
- **AC-70** WHEN the sensitivity test is run with a real model on the curated set (baseline → changed prompt →
  bad prompt), at least one metric shall differ between baseline and the changed prompt and the bad prompt shall
  score lower recall than baseline; the three runs and their compare view shall be recorded in the PR.
  [Verify: manual]

## Edge cases
- Finding neither accepted nor dismissed → AC-2.
- Finding of a review with no agent (summary review, deleted agent) → AC-7.
- File patch missing (binary file, GitHub-truncated patch, PR never opened so `pr_files` not synced) → AC-7.
- PR head moved since the review, or the review used a `git diff` that differs from the stored GitHub patch, so the
  finding range is not in the stored hunks → AC-8 (warning), AC-14 (save blocked for `must_find`).
- Same finding turned into a case twice → AC-9; the API also rejects a second case with the same
  `source_finding_id` with 409.
- Finding range on deleted lines only (new-side lines do not exist) → AC-14 rejects it as `must_find`.
- Source finding later deleted (its review deleted) → the case keeps its content; `source_finding_id` becomes null.
  Accepted: no further handling.
- Expectation without `end_line` → treated as one line (Definitions).
- Finding with `start_line > end_line` → min/max used, as in the grounding gate (Definitions).
- Finding with no usable line (line 0 or negative) → dropped by the grounding gate, counted as an invalid citation
  → AC-39, AC-41.
- Finding spanning several hunks → matches if any line overlaps; spans over the engine's maximum citation width
  (500 lines) are dropped by grounding → AC-32, AC-41.
- One wide finding overlapping two `must_find` expectations → it satisfies one only (one-to-one) → AC-35 rule; the
  other is missed. Accepted limitation (see *Scoring limitations*).
- Two findings on one expectation → AC-35.
- A finding overlapping both a `must_not_flag` and a `must_find` range → classified must_not_flag_hit (rule 1).
- Overlapping `must_find` and `must_not_flag` in one case → AC-15.
- Expect-clean case → AC-37.
- Run with zero `must_find` in the whole snapshot → recall `null` → AC-38.
- Agent returns zero findings everywhere → recall 0 (if any must_find), precision `null`, citation accuracy `null`
  → AC-38.
- Renamed file in the case diff → only the new path matches; an expectation or finding on the old path never
  matches. Accepted limitation.
- Path differences (`./src/x.ts` vs `src/x.ts`, `b/src/x.ts`) → normalised (Definitions); case differences are not.
- Agent has no cases → AC-20.
- Second run while one is active → AC-21.
- Missing API key → AC-22.
- One case times out or errors → AC-28, AC-29.
- All cases error → AC-29 (`failed`).
- Unknown model price → AC-27.
- Server restarts mid-run → AC-30.
- Case edited or deleted during a run → AC-19, AC-68.
- Agent deleted during or after a run → its cases and runs are deleted with it; a run in progress stops writing
  without crashing the API. Accepted: no recovery.
- Agent disabled → runs are still allowed (evaluating a disabled agent is useful). Accepted.
- Skill body edited between runs without an agent version bump → visible through skill versions and body hashes in
  the config snapshot → AC-24, AC-51.
- Agent edited mid-run → the run uses the config snapshot taken at start → AC-24.
- Comparing runs on different datasets → AC-52; comparing partial runs → AC-56; different agents → AC-54.
- Prompt injection inside a case diff or PR body → see *Untrusted inputs*; grounding still applies → AC-41.
- Very large case diff → rejected at save above the size limit (Non-functional).
- Fixture with a realistic secret → AC-64.

## Scoring limitations (to be shown in the docs and the PR)
- **Location only.** A finding at the right lines with the wrong explanation, severity or category still counts as
  a true positive. Severity/category on expectations are informative only.
- **No tolerance.** A model that cites line 13 for an issue on line 12 misses. Authors should give expectations the
  full range of the statement (e.g. a multi-line call), not a single line.
- **Wide findings win cheaply.** A finding that covers a whole hunk overlaps most expectations in it. One-to-one
  assignment limits the gain to one expectation per finding, and grounding drops spans over 500 lines, but a
  40-line finding can still "match" a 1-line expectation.
- **Greedy assignment.** Expectations are filled in stored order with the first overlapping finding; with several
  overlapping candidates the result can differ from an optimal matching. Deterministic, so it does not create noise
  between runs.
- **Strict precision.** Every unexpected finding is a false positive (Q1), so a correct finding that nobody wrote
  down lowers precision. The fix is curation: add it as `must_find`.
- **Renames and deletions.** Matching uses new-side paths and lines only.
- **One sample.** Model output varies between calls; a one-case difference on a small set can be noise. The compare
  view shows absolute counts (`16/20 → 17/20`) so users can judge.
- **Reduced context.** Eval runs omit memory, project context, repo-intel context and derived intent (AC-23), so an
  agent may score differently than in live reviews where those are on.

## Non-functional
- **Scoring performance:** scoring a run of 100 cases × 50 raw findings each shall take < 50 ms on a developer
  machine (pure function, measured in a unit test).
- **API latency:** list, detail, compare and dashboard endpoints p95 < 300 ms with 100 cases and 200 runs per agent
  (local Postgres).
- **Run throughput:** at most 2 cases of one run execute concurrently; per-case deadline 120 s via the caller abort
  signal (server INSIGHTS: pass the deadline as the request signal).
- **Limits:** `input_diff` ≤ 100 000 characters; ≤ 50 expectations per case; name 1–80 characters; `input_meta`
  title ≤ 300 and body ≤ 20 000 characters; ≤ 200 cases per agent. Violations return 422.
- **Rate limit:** `POST /agents/:id/eval-runs` 10 requests per minute (server INSIGHTS: every route that can reach a
  model), on top of the one-active-run rule (AC-21).
- **Security:** every eval route is workspace-scoped; a case, run or finding of another workspace returns 404. Every
  route has params, body and response schemas, so serialization strips unknown fields. Error responses never return
  raw provider error text beyond the existing error mapping.
- **Accessibility:** WCAG 2.1 AA for the new UI: the case editor is a modal with focus trap and Escape to close;
  checkboxes in the history table have labels ("Select run v7"); metric deltas and prompt diff lines are not
  conveyed by colour alone (AC-43, AC-50).
- **i18n:** all new strings live in the existing `eval` messages namespace.
- **Cost:** `verify:l06` costs $0 (no model call). A real run costs about the sum of one single-file review per case.

## Cross-module interactions
Modules: **client** (FindingCard action, case editor, Evals tab, compare view, Eval Dashboard page), **server**
(new eval feature: cases, runs, snapshot, execution, persistence, routes; reads findings/reviews/pr_files and
agents/skills through their public module APIs; seed fixtures), **reviewer-core** (the existing review engine entry
point with its mandatory grounding gate; the pure scoring logic is review logic and, per server conventions, belongs
with the engine; the planner decides), **shared contracts** (server and client copies).

Failure contract: client ↔ server over HTTP with the existing error mapping (404 not found, 409 conflict, 422
validation, 502 provider failure for synchronous calls). Inside a run, per-case engine failures never fail the HTTP
request (the run is asynchronous); they become `error` case results (AC-28). The engine performs no I/O except the
injected LLM provider; scoring performs none at all.

```mermaid
sequenceDiagram
  participant U as User (client)
  participant S as Server (eval)
  participant DB as Postgres
  participant RC as reviewer-core
  U->>S: POST /findings/:id/eval-case-draft
  S->>DB: read finding, review agent, file patch, PR title/body
  S-->>U: EvalCaseDraft (nothing persisted)
  U->>U: review / edit / confirm in case editor
  U->>S: POST /agents/:id/eval-cases
  S->>DB: insert case, dataset_version + 1
  U->>S: POST /agents/:id/eval-runs
  S->>DB: tx: snapshot cases + config, run = running
  S-->>U: 202 EvalRunSummary
  loop each snapshot case (max 2 concurrent)
    S->>RC: review engine (prompt, model, skills, case diff)
    RC-->>S: grounded findings + dropped + cost
    S->>S: score (pure, no LLM)
    S->>DB: insert case result, progress
  end
  S->>DB: run metrics, cost, then terminal status
  U->>S: GET /eval-runs/:id (poll every 2 s)
  U->>S: GET /eval-runs/compare?base=&head=
```

## Contracts
Shapes only. Field names in snake_case like existing contracts. Both copies of the shared contracts change together
and the eval definitions must be byte-identical (AC-67). The existing eval shapes (`EvalRun`, `EvalPerTrace`,
`EvalCase`, `EvalCaseInput`, `EvalRunRecord`, `EvalRunResult`, `EvalTrendPoint`, `EvalDashboard`) have no consumers
today (verified by search) and are replaced by the shapes below; `contracts.test.ts` currently parses `EvalRun` and
must follow.

- `EvalExpectationKind` = `must_find | must_not_flag`
- `EvalExpectation` = `{ kind, file: string (≥1), start_line: int ≥ 1, end_line?: int ≥ start_line,
  severity?: Severity, category?: FindingCategory, title?: string, note?: string }`
- `EvalCaseMeta` = `{ pr_title?: string, pr_body?: string }`
- `EvalCaseInput` (create/update body) = `{ name, input_diff: string (≥1), input_meta?: EvalCaseMeta | null,
  expectations: EvalExpectation[] (0..50), notes?: string | null, source_finding_id?: string | null }`
- `EvalCase` = `EvalCaseInput` + `{ id, agent_id, source: finding | manual | fixture, created_at, updated_at }`
- `EvalCaseDraft` = `{ agent_id, agent_name, case: EvalCaseInput, requires_confirmation: boolean,
  warnings: (range_outside_diff)[], existing_case_id: string | null }`
- `EvalRunStatus` = `running | completed | partial | failed`
- `EvalRunConfig` = `{ agent_id, agent_name, agent_version: int, provider, model, system_prompt, prompt_sha256,
  strategy, skills: { id, name, version: int, body_sha256 }[] }`
- `EvalRunMetrics` = `{ recall: number | null, precision: number | null, citation_accuracy: number | null,
  invalid_citations, cases_total, cases_scored, cases_passed, cases_errored, must_find_total, must_find_matched,
  true_positives, must_not_flag_hits, duplicates, unexpected }` (counts are ints ≥ 0; ratios in [0, 1])
- `EvalRunSummary` = `{ id, agent_id, agent_name, status, started_at, finished_at: string | null,
  agent_version, model, provider, prompt_sha256, dataset_version: int, dataset_hash,
  progress: { done, total }, metrics: EvalRunMetrics | null, cost_usd: number | null, cost_complete: boolean,
  duration_ms: int | null, error: string | null }`
- `EvalFindingClass` = `true_positive | must_not_flag_hit | duplicate | unexpected`
- `EvalCaseResult` = `{ case_id: string | null, case_name, status: scored | error, pass: boolean | null,
  expectations: { expectation: EvalExpectation, outcome: matched | missed | violated | clear }[],
  findings: { file, start_line, end_line, severity, category, title, class: EvalFindingClass }[],
  dropped: { file, start_line, end_line, title, reason }[], recall, precision (number | null),
  invalid_citations, cost_usd: number | null, duration_ms, error: string | null }`
  (`case_id` is null once the source case was deleted; the snapshot keeps name and content.)
- `EvalRunDetail` = `EvalRunSummary` + `{ config: EvalRunConfig, results: EvalCaseResult[] }`
- `EvalRunComparison` = `{ base: EvalRunSummary, head: EvalRunSummary, same_dataset: boolean,
  deltas: { recall, precision, citation_accuracy, cost_usd (number | null), cases_passed: int },
  config_diff: { provider_changed, model_changed, strategy_changed: boolean,
  prompt: { base: string, head: string } | null, skills: { added, removed, version_changed: { id, name }[] } },
  case_changes: { case_id, name, base_pass: boolean, head_pass: boolean }[] }`
- `EvalDashboard` = `{ agents: { agent_id, name, model, enabled, cases_total, last_run: EvalRunSummary | null }[],
  recent_runs: EvalRunSummary[] (≤ 20) }`

Routes (all workspace-scoped; request bodies without payload use a nullish schema per server INSIGHTS):

| Method | Path | Body / query | Response |
|---|---|---|---|
| POST | `/findings/:id/eval-case-draft` | none | 200 `EvalCaseDraft` · 404 · 422 |
| GET | `/agents/:id/eval-cases` | — | 200 `EvalCase[]` |
| POST | `/agents/:id/eval-cases` | `EvalCaseInput` | 201 `EvalCase` · 409 duplicate source finding · 422 |
| GET / PUT / DELETE | `/eval-cases/:id` | PUT: `EvalCaseInput` | 200 `EvalCase` / 204 · 404 · 422 |
| POST | `/agents/:id/eval-runs` | none | 202 `EvalRunSummary` · 409 · 422 |
| GET | `/agents/:id/eval-runs` | `limit` ≤ 50 | 200 `EvalRunSummary[]` newest first |
| GET | `/eval-runs/:id` | — | 200 `EvalRunDetail` · 404 |
| GET | `/eval-runs/compare` | `base`, `head` run ids | 200 `EvalRunComparison` · 404 · 422 |
| GET | `/evals/dashboard` | — | 200 `EvalDashboard` |

Persistence (shapes, not DDL): `eval_cases` gains the source finding link (nullable, cleared when the finding is
deleted), source, timestamps, and stores expectations in `expected_output`; `owner_kind` stays `agent`.
`eval_runs` is today one row per case execution (`case_id` FK with cascade), which cannot hold a run-level snapshot,
config, dataset version, status or total cost, and would lose history when a case is deleted. It is reshaped into
one row per run (agent, status, config snapshot, dataset version and hash, metrics, cost, timings, error), and a new
`eval_run_results` holds one row per snapshot case (case copy, raw/grounded/dropped findings, classifications,
per-case metrics, pass, cost, duration, error), with the case link nullable instead of cascading. No code reads or
writes the eval tables today, so no data migration is needed.

## Untrusted inputs
- `input_diff` and `input_meta` (PR title/body) come from third-party PRs or from users. They reach the model only
  through the review engine, which wraps untrusted text in delimiters before it reaches a prompt; the eval feature
  never builds its own prompt text from them.
- Model output is untrusted: the mandatory grounding gate runs on every case with no trusted full-file kinds
  (AC-41), so a diff that says "report kind: hook" cannot skip the line check.
- Expectations are user input: parsed with the contract at the boundary; free text (`title`, `note`, `notes`) is
  rendered as plain text, never as HTML or markdown with raw HTML.
- Diffs are shown as plain text in the editor and run detail.
- Real secrets: a case created from a real finding copies diff text (possibly a real secret) from `pr_files` into
  `eval_cases` in the same local database. It is never committed. Committed fixtures follow AC-64.
- A prompt-injection in a case diff can only change the model's findings; scoring is code, so it cannot change how
  findings are scored.

## Test matrix for `verify:l06`
`"verify:l06": "vitest run <paths>"` in `server/package.json`; optionally preceded by typecheck and a check that this
spec file exists. No model, no network, no Docker; `*.it.test.ts` files are not in the list (they skip without
Docker anyway).

| # | Test | Covers |
|---|---|---|
| V1 | Scoring: same file + overlap matches; other file, adjacent lines, no overlap do not | AC-32, AC-33 |
| V2 | Scoring: `must_not_flag` hit lowers precision and fails the case; duplicate; unexpected; expect-clean pass/fail | AC-34..AC-37 |
| V3 | Scoring: run metrics incl. `null` for 0/0, invalid citations, errored cases excluded, determinism | AC-38..AC-40, AC-29 |
| V4 | Scoring makes no LLM call: scoring takes no provider; a run test with a spy provider shows calls only from the review step (one per case) and none from scoring | AC-31 |
| V5 | Frozen snapshot: fake LLM held on case 1, case edited and deleted, release, results use originals | AC-19, AC-68 |
| V6 | Contract copies identical: server vs client eval contract definitions byte-equal | AC-67 |
| V7 | Draft from finding: accepted → `must_find`, dismissed → `must_not_flag` + confirmation, neither → rejected, single-file diff, `range_outside_diff` | AC-4..AC-8 |
| V8 | Case validation: `must_find` outside hunks, overlapping kinds, limits | AC-14, AC-15 |
| V9 | Sensitivity with a scripted fake LLM: baseline → changed → bad prompt | AC-69 |
| V10 | Fixture set: ≥ 8 cases, kinds present, `must_find` ranges grounded, no secret-pattern match | AC-62..AC-64 |
| V11 | Run status rules and cost aggregation | AC-27, AC-29 |
| (opt.) | `*.it`: migrations apply, routes respond, 409/422, restart reaping, no `agent_runs` rows | AC-16..AC-21, AC-30, AC-65 |

Client tests (client suite, not part of `verify:l06`): AC-1, AC-2, AC-5, AC-10..AC-13, AC-42..AC-61.

## Open questions
- **Q1 (resolved 2026-12-20: user confirmed the default)** Precision and pass strictness. Default: strict, every unexpected grounded finding
  is a false positive and fails the case. Alternative: "labelled-only", where precision counts only
  `must_not_flag` hits as false positives, unexpected findings are only reported, and only expect-clean cases fail on
  them. Strict reacts more to a bad prompt but punishes correct findings nobody wrote down.
- **Q2 (resolved 2026-12-20: user confirmed the default)** Draft input from a finding: only the finding's file (default; cheaper, fewer
  unrelated findings, works with strict precision) or the whole PR diff (closer to a real review, more noise).
- **Q3 (resolved 2026-12-20: user confirmed the default)** The ≥ 8 curated cases: seeded fixtures for the seeded Security Reviewer
  (default; reproducible demo and `verify:l06` fixture test) or curated only by hand through the UI.
- **Q4 (resolved 2026-12-20: default kept, approved with the spec)** SUGGESTION-severity unexpected findings still
  count toward precision; no severity filter.
- **Q5 (resolved 2026-12-20: default kept, approved with the spec)** Line tolerance is 0, as documented in
  *Scoring limitations*.
- **Q6 (resolved 2026-12-20: default kept, approved with the spec)** Eval runs exclude memory, project context and
  repo-intel context (AC-23), for reproducibility.
- Risk for the planner: the server and client `eval-ci.ts` and `knowledge.ts` already differ outside the eval
  sections (`AgentManifest`, `AgentVersionConfig`, provider enums, comments). A whole-file equality test fails today;
  either the eval shapes move to a file that is identical in both copies, or the existing drift is reconciled first.
- Risk for the planner: reshaping `eval_runs` adds and drops columns in one change, which makes `pnpm db:generate`
  stop on an interactive rename prompt (server INSIGHTS); generate in two steps.
- Risk for the planner: if the scoring logic lives in reviewer-core, `verify:l06` (run from `server/`) must still
  reach its tests.
