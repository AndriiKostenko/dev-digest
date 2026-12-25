# Eval pipeline

Explanation of how an agent's regression cases are stored, run and scored. Spec: [specs/SPEC-05-eval-pipeline.md](specs/SPEC-05-eval-pipeline.md).
HTTP routes and tables: [server/docs/eval-api.md](../server/docs/eval-api.md). Running the checks: [server/docs/eval-verify.md](../server/docs/eval-verify.md).

An eval case is a small diff plus expectations: places where the agent must report a finding (`must_find`) and places
where it must not (`must_not_flag`). A run sends every case of one agent through the same review engine a live review
uses, then scores the findings with plain code. No model judges another model's answer.

## Structure

```mermaid
flowchart LR
  subgraph Client["Next.js client"]
    FC["FindingCard<br/>Turn into eval case"]
    TAB["Agent editor: Evals tab"]
    DASH["/eval dashboard"]
  end
  subgraph API["Fastify API (modules/eval)"]
    SVC["EvalService"]
    DOM["domain: drafts, hashes,<br/>status, compare"]
  end
  subgraph Core["reviewer-core"]
    RUN["reviewPullRequest"]
    SCORE["scoreCase / aggregateRunMetrics"]
  end
  DB[("Postgres<br/>eval_* tables")]
  LLM["LLM provider"]
  FC --> SVC
  TAB --> SVC
  DASH --> SVC
  SVC --> DOM
  SVC --> RUN
  RUN --> LLM
  SVC --> SCORE
  SVC --> DB
```

The service wires and persists; the review and the scoring live in `reviewer-core`
(`server/src/modules/eval/service.ts:13`).

## Scoring

Scoring is pure and deterministic: no model, network, database or clock (`reviewer-core/src/eval/score.ts:10-17`).
Only grounded findings, the ones that passed the citation gate, are matched. Findings the gate dropped are counted as
invalid citations and never matched (`reviewer-core/src/eval/score.ts:147`, `server/src/modules/eval/service.ts:293-295`).

**Overlap.** A finding matches an expectation when both name the same file and their inclusive line ranges intersect
(`reviewer-core/src/eval/score.ts:44-49`). Paths are compared after stripping one leading "./", "a/" or "b/"
prefix (`reviewer-core/src/eval/score.ts:27-32`). A missing `end_line` means one line, and reversed bounds are swapped
(`reviewer-core/src/eval/score.ts:35-38`).

**Classification of a case's grounded findings**, in scoring order (file, start line, end line, title;
`reviewer-core/src/eval/score.ts:73-81`):

1. A finding overlapping any `must_not_flag` is `must_not_flag_hit` (`reviewer-core/src/eval/score.ts:96-98`).
2. Each `must_find`, in stored order, claims the first still-unclassified overlapping finding, which becomes
   `true_positive`. The assignment is greedy and one-to-one (`reviewer-core/src/eval/score.ts:101-109`).
3. A remaining finding that overlaps a matched `must_find` is a `duplicate`; any other is `unexpected`
   (`reviewer-core/src/eval/score.ts:112-116`).

Every grounded finding that is not a `true_positive` is a false positive. A case passes when every `must_find` is
matched and there is no false positive (`reviewer-core/src/eval/score.ts:138-142`). A case with only `must_not_flag`
expectations, or none, therefore passes only on zero findings. Expectation outcomes are `matched`/`missed` for a
`must_find` and `violated`/`clear` for a `must_not_flag` (`reviewer-core/src/eval/score.ts:128-133`).

Case recall is matched / total `must_find`, case precision is true positives / grounded findings; each is `null` when
the denominator is 0 (`reviewer-core/src/eval/score.ts:83-85`, `:145-146`).

**Run metrics** are micro-averaged over scored cases (`reviewer-core/src/eval/score.ts:164-169`):

| Metric | Formula | Evidence |
|---|---|---|
| `recall` | matched `must_find` / all `must_find` | `reviewer-core/src/eval/score.ts:206` |
| `precision` | true positives / grounded findings | `reviewer-core/src/eval/score.ts:207` |
| `citation_accuracy` | grounded / (grounded + invalid citations) | `reviewer-core/src/eval/score.ts:208` |

Cases that ended in `error` are left out of every ratio and counted in `cases_errored`
(`reviewer-core/src/eval/score.ts:183-186`). A 0/0 ratio is `null`, not 0.

## Run lifecycle

`POST /agents/:id/eval-runs` returns the `running` run at once and executes it in the background; the client polls.

```mermaid
sequenceDiagram
  participant C as Client (Evals tab)
  participant S as EvalService
  participant D as Postgres
  participant R as reviewer-core
  participant L as LLM provider

  C->>S: POST /agents/:id/eval-runs
  S->>D: one transaction: advisory lock, active check, snapshot cases, insert run + pending results
  alt run already running
    S-->>C: 409 eval_run_active
  else no cases
    S-->>C: 422 eval_no_cases
  else started
    S-->>C: 202 running run
  end
  loop at most 2 cases at a time
    S->>R: reviewPullRequest(snapshot case, frozen config, 120 s signal)
    R->>L: review calls
    L-->>R: findings
    R-->>S: grounded findings + dropped
    S->>S: scoreCase
    S->>D: save result, progress_done + 1
  end
  S->>D: metrics, cost, duration, then terminal status
  loop while a run is running
    C->>S: GET /eval-runs/:id (every 2 s)
    S-->>C: detail with finished results
  end
```

- **Start.** One transaction takes a per-agent advisory lock, checks for a `running` run of the agent, copies every case
  into the run (`eval_run_results.case_snapshot`) and writes the run with the frozen config and a dataset hash
  (`server/src/modules/eval/repository/run.repo.ts:119-170`). The run reads only that snapshot; later case edits or
  deletes do not change it (`server/src/modules/eval/service.ts:205-210`).
- **Execution.** Workers pull cases from a shared index, at most `EVAL_RUN_CONCURRENCY` (2) at a time
  (`server/src/modules/eval/constants.ts:4`, `server/src/modules/eval/service.ts:227-239`). Each case goes through
  `reviewPullRequest` with the case diff, the frozen prompt, model and strategy, the skill blocks captured at start and
  an abort signal (`server/src/modules/eval/service.ts:280-290`). The task line tells the agent to report only defensible
  findings and says zero findings is valid (`server/src/modules/eval/service.ts:54-63`).
- **Per-case deadline.** `EVAL_CASE_DEADLINE_MS` (120 s) aborts the review signal and races the review, so a provider
  that ignores the signal still times out (`server/src/modules/eval/constants.ts:7`,
  `server/src/modules/eval/service.ts:269-292`). Any failure of one case becomes a result with status `error` and a
  reason of at most 500 characters; the other cases continue (`server/src/modules/eval/service.ts:51`, `:315-328`).
- **Provider failure.** If the provider cannot be resolved, the run is marked `failed` before any case runs
  (`server/src/modules/eval/service.ts:217-225`).
- **Progress.** Each case result is written first, then `progress_done` is incremented in the same transaction, only
  for a still-`pending` row (`server/src/modules/eval/repository/run.repo.ts:190-227`).
- **Finish.** Metrics, cost and duration are written, then the status in a second update that applies only while the
  run is `running` (`server/src/modules/eval/repository/run.repo.ts:229-249`).
- **Terminal status.** `completed` when every case was scored, `failed` when none was, otherwise `partial`
  (`server/src/modules/eval/domain.ts:332-340`). Run cost is the sum of known case costs; `cost_complete` is false
  when any case cost is unknown (`server/src/modules/eval/domain.ts:342-358`).
- **Interrupted runs.** Runs execute in the server process. At boot every run left `running` becomes `failed` with the
  error `interrupted by server restart` (`server/src/app.ts:88-94`,
  `server/src/modules/eval/repository/run.repo.ts:341-349`, `server/src/modules/eval/constants.ts:19`).

The run reuses the shared engine, so a case is reviewed exactly as a live review is. The engine accepts an optional
`signal` forwarded to every model call (`ReviewInput.signal`, `reviewer-core/src/review/run.ts:118`, applied at `:213`;
see [reviewer-core README](../reviewer-core/README.md#public-api)).

## Versioning and comparison

- Every case create, update or delete bumps the agent's dataset version in the same transaction
  (`server/src/modules/eval/repository/case.repo.ts:93-102`, `:155`, `:187`, `:199`).
- A run stores the dataset version and a dataset hash: SHA-256 of canonical JSON (sorted keys) of the cases' ids, diffs,
  meta and expectations, ordered by case id. Key order, case order and absent versus `undefined` fields do not change
  it (`server/src/modules/eval/domain.ts:277-304`).
- The run's config snapshot holds agent id, name and version, provider, model, system prompt with its SHA-256,
  strategy, and each enabled linked skill with a body hash (`server/src/modules/eval/domain.ts:310-328`).
- Comparing two runs orders them older to newer whatever order they were passed in. It reports metric deltas,
  `same_dataset` (equal dataset hashes), config differences (provider, model, strategy, prompt, skills added, removed
  or changed) and cases whose pass state flipped (`server/src/modules/eval/domain.ts:378-442`). Runs of different
  agents, or a run that is not `completed` or `partial`, are rejected (`server/src/modules/eval/domain.ts:384-391`).

## Cases from findings

`POST /findings/:id/eval-case-draft` builds a prefilled case and stores nothing
(`server/src/modules/eval/service.ts:90-101`). An accepted finding becomes one `must_find` with the finding's range,
title, severity and category. A dismissed one becomes one `must_not_flag` and the draft sets
`requires_confirmation`. A finding that is neither is rejected (`server/src/modules/eval/domain.ts:154-203`). The diff is
the stored patch of the finding's file under a `diff --git` header (`server/src/modules/eval/domain.ts:117-119`). The
draft carries the warning `range_outside_diff` when the range hits no hunk line
(`server/src/modules/eval/domain.ts:180-183`).

Saving a case validates it: size limits, each `must_find` must intersect a hunk of its file, and no `must_find` may
overlap a `must_not_flag` (`server/src/modules/eval/domain.ts:219-269`). One case can exist per source finding
(`server/src/db/schema/eval.ts:48`).

## Client

- `FindingCard` shows "Turn into eval case" (`client/src/components/findings/FindingCard/FindingCard.tsx:159`);
  the draft opens in `EvalCaseEditor` (`client/src/components/evals/EvalCaseEditor/EvalCaseEditor.tsx`).
- The agent editor has an `evals` tab (`client/src/app/agents/[id]/_components/AgentEditor/constants.ts:15`) rendering
  `EvalsTab`, which starts runs, lists cases and run history, shows a run's detail and opens `CompareView`
  (`client/src/app/agents/[id]/_components/AgentEditor/_components/EvalsTab/EvalsTab.tsx:36`, `:125`).
- `/eval` is the Eval Dashboard in the sidebar (`client/src/vendor/ui/nav.ts:42`,
  `client/src/app/eval/_components/EvalDashboardView/EvalDashboardView.tsx:145`).
- Run and history queries refetch every `EVAL_RUN_POLL_MS` (2 s) while a run is `running`
  (`client/src/lib/hooks/evals.ts:19`, `:124`, `:134`).
- The seeded Security Reviewer has curated fixture cases (`server/src/db/seed-eval-cases.ts:28`). The e2e flow
  `e2e/specs/15-eval-dashboard.flow.json` covers the dashboard without a model call.
