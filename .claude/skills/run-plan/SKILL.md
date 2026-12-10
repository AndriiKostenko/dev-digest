---
name: run-plan
description: "Implements an approved DevDigest Development Plan end to end with the project agents: plan preflight → implementer batches → review loop (architecture-reviewer, correctness-reviewer and a plan-verifier gap pass in parallel, implementer fix rounds until clean or the round limit) → docs (tests optional) → final plan-verifier → /pr-self-review full. Starts after spec-creator and implementation-planner were run by hand: takes the saved plan file, or the latest Development Plan in this conversation. Started only by the user with /run-plan."
argument-hint: "[plan file] [--mode single|multi] [--rounds N] [--tests] [--no-docs] [--resume <run id>]"
disable-model-invocation: true
metadata:
  version: "2.0.0"
  updated: "2026-12-10"
  scope: "whole repo (orchestrates the agents in .claude/agents)"
---

# /run-plan: implement an approved plan

You are the orchestrator. The agents do the work; you pass reports between them, ask the user at the gates, keep
the run state, and decide loop exits by the rules below. Never do an agent's job yourself (no code edits, no
reviews, no plan changes). Spec and plan are made before this skill, by hand: spec-creator writes and the user
approves the spec; implementation-planner writes the plan and the user answers its questions. The agents' own
rules live in their files and in [.claude/agents/README.md](../../agents/README.md).

Brief templates for every agent call: [references/briefs.md](references/briefs.md). Use them as written.

Input: `$ARGUMENTS`

## Rules for the whole run

1. **Gates are the user's.** Ask with AskUserQuestion whenever a rule says "escalate": one decision per question,
   2–4 options, the recommended one first and marked "(Recommended)". Never accept an open CRITICAL, mark a spec
   implemented, commit, push or open a PR on your own.
2. **Parallel means one message.** Agents marked ‖ start in a single message with several Agent calls.
3. **Fresh implementer runs.** Every implementer call (batch, fix round) is a new Agent call with the full plan
   text. Never continue an implementer with SendMessage: its context is already at its largest.
4. **Reports go to the run folder.** Save each agent's full report as `<run>/reports/<NN>-<agent>-<label>.md`; keep
   only its verdict and the items you act on in your context.
5. **One status line per step** (e.g. "Review round 2: arch PASS · correctness 1 WARNING · gap NO GAPS → fix
   round").
6. **Stop on BLOCKED.** `Status: BLOCKED`, `Plan issues` or a BLOCKED verdict stops the run: show the reason and
   escalate.
7. **No agent models in Agent calls.** Each agent's frontmatter sets its model (`architecture-reviewer`,
   `plan-verifier`, `doc-writer`: sonnet; `correctness-reviewer`: opus; `implementer`: the session's). Pass a
   `model` only when the user asks.

## Phase 0: Intake and preflight

1. **Parse `$ARGUMENTS`:** a plan file path; flags `--mode single|multi` (overrides the plan's Q1
   recommendation), `--rounds N` (review rounds, default 3, max 5), `--tests` (run test-writer), `--no-docs`,
   `--resume <run id>`.
2. **Resume:** with `--resume`, read `<run>/state.md` and continue at its `Phase`; skip the rest of Phase 0.
3. **Find the plan:**
   - a file given → use it;
   - no file → take the latest `## Development Plan` returned by implementation-planner in this conversation,
     with the user's answers already applied, and save it to `<specs folder>/plans/SPEC-NN-<slug>.plan.md`
     (`<specs folder>` = the folder of the spec on its `Spec:` line; `docs/specs/plans/` for a technical plan);
   - neither → reply: "Run spec-creator and implementation-planner first, then `/run-plan <plan file>`", and stop.
4. **Preflight** (deterministic, no agent):
   `node .claude/skills/run-plan/scripts/preflight.mjs <plan file>`
   - `PREFLIGHT: FAIL` → show its problems and stop: the plan goes back to implementation-planner (or the spec to
     spec-creator) by hand;
   - `PASS` → note the spec, steps, batches and the plan's recommended mode. Mode = `--mode`, else the plan's
     recommendation, else multi.
5. **Branch and tree.** `git branch --show-current`, `git status --short`. On `main`: escalate "Create branch
   `feat/<slug>` (Recommended) / stop". Uncommitted changes that are not this feature: say they will count in
   `/pr-self-review` and ask whether to continue.
6. **Context.** Read the touched modules' `INSIGHTS.md` (root for cross-module); name the 2–3 relevant entries.
7. **Run folder.** `<run>` = `$(git rev-parse --git-path run-plan)/<run id>`, run id = `SPEC-NN` (technical
   plan: `<yyyymmdd>-<slug>`). Create `<run>/reports/` and `<run>/state.md` from the template at the end.

**Single-agent mode:** one implementer run with the whole plan → Phase 4 (final plan-verifier) → Phase 5. Run
Phase 2 only if the user asks.

## Phase 1: Implement

1. Take "Execution batches" (no table: one batch with every step). Run batches in dependency order; batches with
   the same predecessors that list each other under `Parallel with` start ‖ in one message. Brief:
   "Implement batch".
2. After each wave, read each report's Status:
   - `DONE` → next wave;
   - `PARTIAL` / `BLOCKED` / `Plan issues` → stop and escalate with the blockers: "Fix the plan with
     implementation-planner and resume (Recommended) / retry the batch with <hint> / stop".
3. Collect "For reviewers" and "INSIGHTS candidates" from every report into state.

## Phase 2: Review loop

Reviewers run read-only in parallel, the implementer fixes what they confirm, and the reviewers check again, until
nothing actionable is left or the round limit is hit. Keep a **findings ledger** in `<run>/state.md`.

**Round r (r = 1 … `--rounds`, default 3):**

1. **Review ‖** (one message):
   - round 1: `architecture-reviewer` · `correctness-reviewer` · `plan-verifier` with `Mode: gap`;
   - later rounds: every reviewer that reported something actionable in the previous round, plus
     `architecture-reviewer` whenever the last fix touched `server/src` or `client/src` (fixes move code, and its
     `lint:arch` run is cheap). Skip `architecture-reviewer` when the change has no server/client source at all.
2. **Triage** (you, no agent). Actionable:
   - architecture-reviewer and correctness-reviewer findings with severity CRITICAL or WARNING;
   - gap report rows `Missing` or `Contradicts`.
   Not actionable in the loop: SUGGESTION findings and "Pre-existing" items (final summary; the user may ask for
   them at the end); gap rows `Not verifiable` (they go to the final verifier).
   Merge into the ledger with your own ids `L1, L2, …`, never reused (reviewers restart `A1`/`B1` every round).
   Two findings are the same when they name the same file and the same root cause, even if line numbers moved;
   keep one entry with every source.
3. **Escalate instead of fixing** when a finding:
   - needs behaviour the spec does not state or rules out → "Defer and record (Recommended) / fix anyway / stop
     and change the spec by hand";
   - is disputed: the implementer answered "not fixed: <reason>" last round and the reviewer reports it again →
     show both sides: "Keep the code, record the reviewer's point / fix as the reviewer says";
   - stays open after **2 fix attempts** → "Record it and stop fixing it / one more attempt with <hint>".
4. **Exit** when no actionable finding is open → Phase 3.
5. **Limit.** If r = `--rounds` and actionable findings remain, escalate: "Continue and record the open WARNINGs
   (Recommended when only WARNINGs remain) / one more round / stop". An open CRITICAL is never carried silently:
   it needs the user's explicit choice.
6. **Fix round.** Group open findings by package. Disjoint package groups start ‖ as separate implementer runs;
   findings that span packages go to one run. Brief: "Fix round", each finding with its ledger id.
7. Update the ledger from each "Fixes" table (`fixed` / `not fixed: <reason>`), count the attempt, r = r + 1,
   back to step 1.

Round 1 always runs; round 2 runs when round 1 found anything (it confirms the fixes); round 3 is rare.

## Phase 3: Docs (tests optional)

1. `doc-writer` (brief "Docs"), unless `--no-docs` or the plan's execution mode skips it. With `--tests`, start
   `test-writer` (brief "Tests") ‖ in the same message.
2. Without `--tests`, the only tests are the ones the plan's steps tell the implementer to write. An AC with
   `[Verify: unit]` or `[Verify: integration]` whose test is not in any step ends as `Partially met` in Phase 4:
   say so in the summary instead of adding tests yourself.
3. With `--tests`, suspected bugs (`it.fails('BUG?: …')`) go to one implementer "Fix round" (fix the code, turn
   each `it.fails` into `it`), then one `correctness-reviewer` "Re-review" of that fix. At most 2 such rounds,
   then escalate.

## Phase 4: Final verification

1. `plan-verifier` (final mode, brief "Final verify").
2. `Not met` / `Partially met` items or unplanned changes: one implementer "Fix round" with them as ledger
   findings, then the final verifier again. At most 2 rounds, then escalate with the matrix rows. A
   `Partially met` that only lacks a test (no `--tests`) is reported, not fixed.
3. `Needs runtime` items: list what to run or look at. Ask before starting anything heavy (`./scripts/dev.sh`,
   e2e flows, Docker): the machine is shared with other agents.

## Phase 5: Gate and wrap-up

1. Run `/pr-self-review full` (Skill). `BLOCK` → one implementer "Fix round" with its CRITICALs, then rerun (its
   caches reuse unchanged buckets and checks). At most 2 rounds, then escalate. Never waive a finding yourself.
2. **Summary to the user** (≤ 40 lines): plan and spec; batches; review rounds with findings fixed, deferred and
   disputed; docs (and tests); final matrix counts; ACs left `Partially met` for lack of a test; `Needs runtime`
   items; open WARNINGs and SUGGESTIONs; proposed CLAUDE.md/INSIGHTS.md edits; the run folder.
3. Ask, as separate decisions: "Mark `<spec>` as `Status: implemented`?" (only when every AC is `Met` and the user
   confirmed every `Needs runtime` item; otherwise say what is missing), then "Commit the change?" (propose the
   message). Pushing and the PR are separate questions.
4. Run `/engineering-insights` with the INSIGHTS candidates from the reports.
5. Set `Phase: done` in state.

## State file template (`<run>/state.md`)

```markdown
# SDD run <run id>
Phase: intake | implement | review | docs | verify | gate | done
Mode: single | multi · Rounds limit: 3 · Tests: off | on · Branch: <branch> · Started: <date>
Spec: <path> · Plan: <path>

## Batches
| Batch | Status | Report |
|---|---|---|

## Review rounds
| Round | Reviewers | Actionable | Fixed | Escalated | Reports |
|---|---|---|---|---|---|

## Findings ledger
| ID | Source | Severity | Location | Root cause | Status (open/fixed/disputed/deferred/accepted) | Attempts |
|---|---|---|---|---|---|---|

## Decisions
- <escalation> → <user's answer>

## For the summary
- INSIGHTS candidates, proposed edits outside code, Needs runtime, Not covered, Partially met for lack of a test
```

Update it after every agent result and every user answer, so `/run-plan --resume <run id>` can continue from the
recorded phase in a new session.
