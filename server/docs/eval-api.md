# Eval API and data model

Reference for the eval module (`server/src/modules/eval`): HTTP routes, limits and tables. How it works:
[../../docs/eval-pipeline.md](../../docs/eval-pipeline.md). Spec: [../../docs/specs/SPEC-05-eval-pipeline.md](../../docs/specs/SPEC-05-eval-pipeline.md).

Every route resolves the workspace and answers 404 for ids of another workspace's objects
(`server/src/modules/eval/routes.ts:19-31`). Body and response shapes are the Zod contracts in
`server/src/vendor/shared/contracts/eval.ts`; the client copy must stay byte-identical, which
`server/test/eval-contract-copies.test.ts` checks (`server/src/vendor/shared/contracts/eval.ts:9-10`).

## Routes

| Method and path | Success | Errors | Evidence |
|---|---|---|---|
| `POST /findings/:id/eval-case-draft` (no body) | 200 `EvalCaseDraft`, nothing stored | 404 unknown finding; 422 `eval_draft_unavailable` (review without agent, or no stored diff of the file or diff over the limit); 422 neither accepted nor dismissed | `server/src/modules/eval/routes.ts:36-43`, `server/src/modules/eval/service.ts:91-101`, `server/src/modules/eval/domain.ts:159-161` |
| `GET /agents/:id/eval-cases` | 200 cases | 404 unknown agent | `server/src/modules/eval/routes.ts:45-52` |
| `POST /agents/:id/eval-cases` | 201 `EvalCase` | 409 `eval_case_duplicate_source`; 422 rules | `server/src/modules/eval/routes.ts:54-63`, `server/src/modules/eval/repository/case.repo.ts:158-163` |
| `GET /eval-cases/:id` | 200 | 404 | `server/src/modules/eval/routes.ts:65-72` |
| `PUT /eval-cases/:id` | 200 | 404; 422 rules | `server/src/modules/eval/routes.ts:74-81` |
| `DELETE /eval-cases/:id` | 204 | 404 | `server/src/modules/eval/routes.ts:83-91` |
| `POST /agents/:id/eval-runs` (no body) | 202 `EvalRunSummary` with status `running` | 404 unknown agent; 409 `eval_run_active`; 422 `eval_no_cases` | `server/src/modules/eval/routes.ts:94-106`, `server/src/modules/eval/service.ts:142-155` |
| `GET /agents/:id/eval-runs?limit=` | 200 history, newest first | 404 unknown agent | `server/src/modules/eval/routes.ts:108-115`, `server/src/modules/eval/repository/run.repo.ts:258-271` |
| `GET /eval-runs/compare?base=&head=` | 200 `EvalRunComparison` | 404 unknown run; 422 different agents or a run not `completed`/`partial` | `server/src/modules/eval/routes.ts:118-125`, `server/src/modules/eval/service.ts:185-188` |
| `GET /eval-runs/:id` | 200 `EvalRunDetail` (config and finished results) | 404 | `server/src/modules/eval/routes.ts:127-134`, `server/src/modules/eval/repository/run.repo.ts:274-286` |
| `GET /evals/dashboard` | 200 `EvalDashboard` | none | `server/src/modules/eval/routes.ts:136-139` |

Status mapping: the codes `eval_run_active` and `eval_case_duplicate_source` map to 409, `eval_no_cases` and
`eval_draft_unavailable` to 422 (`server/src/platform/errors.ts:54-57`); a `ValidationError` is 422
(`server/src/platform/errors.ts:25-28`).

`POST /agents/:id/eval-runs` is rate limited to 10 requests per minute, because every run makes one model call per case
(`server/src/modules/eval/routes.ts:93-99`).

Details:

- `limit` on the history is an integer 1 to 50 (`server/src/vendor/shared/contracts/eval.ts:286-288`); the default and
  the maximum are `EVAL_HISTORY_LIMIT`, 50 (`server/src/modules/eval/constants.ts:10`,
  `server/src/modules/eval/service.ts:172-176`).
- `base` and `head` must be UUIDs (`server/src/vendor/shared/contracts/eval.ts:292-295`).
- `GET /eval-runs/:id` lists only results that are no longer `pending`
  (`server/src/modules/eval/repository/run.repo.ts:273-284`).
- The dashboard lists the agents of the workspace that have at least one case, each with its latest run, and the 20 most
  recent runs of the workspace (`server/src/modules/eval/repository/run.repo.ts:288-339`,
  `server/src/modules/eval/constants.ts:13`).

## Case limits

Checked by the contract and again by `validateCaseInput` (`server/src/modules/eval/domain.ts:219-245`):

| Limit | Value | Evidence |
|---|---|---|
| `name` length | 1 to 80 | `server/src/vendor/shared/contracts/eval.ts:19` |
| `input_diff` length | 1 to 100,000 | `server/src/vendor/shared/contracts/eval.ts:17` |
| expectations per case | 50 | `server/src/vendor/shared/contracts/eval.ts:18` |
| `input_meta.pr_title`, `pr_body` | 300, 20,000 | `server/src/vendor/shared/contracts/eval.ts:20-21` |
| cases per agent | 200 | `server/src/vendor/shared/contracts/eval.ts:22`, `server/src/modules/eval/domain.ts:208-212` |

An expectation needs `kind` (`must_find` or `must_not_flag`), `file`, `start_line` of at least 1 and optionally
`end_line` of at least `start_line`, plus optional `severity`, `category`, `title` and `note`
(`server/src/vendor/shared/contracts/eval.ts:29-47`).

## Data model

```mermaid
erDiagram
  agents ||--o{ eval_cases : "owner_id (owner_kind agent)"
  agents ||--o| eval_dataset_versions : "agent_id"
  agents ||--o{ eval_runs : "agent_id"
  eval_runs ||--o{ eval_run_results : "run_id"
  eval_cases ||--o{ eval_run_results : "case_id (set null on delete)"
  findings ||--o| eval_cases : "source_finding_id (unique, set null)"
  eval_cases {
    uuid id PK
    text name
    text input_diff
    jsonb input_meta
    jsonb expected_output
    text source "finding, manual, fixture"
  }
  eval_dataset_versions {
    uuid agent_id PK
    int version
  }
  eval_runs {
    uuid id PK
    text status "running, completed, partial, failed"
    jsonb config
    int dataset_version
    text dataset_hash
    jsonb metrics
    int progress_done
    int progress_total
  }
  eval_run_results {
    uuid id PK
    int position
    jsonb case_snapshot
    text status "pending, scored, error"
    bool pass
  }
```

Tables are in `server/src/db/schema/eval.ts`:

- `eval_cases` (`:23-51`): expectations are stored in `expected_output`; `source_finding_id` has a unique index, so one
  case exists per finding.
- `eval_runs` (`:53-92`): `ran_at` is exposed as `started_at`; `metrics` holds the full `EvalRunMetrics` and `recall`,
  `precision` and `citation_accuracy` are copied to columns.
- `eval_run_results` (`:94-124`): one row per case of the run, unique on `(run_id, position)`; `case_snapshot` holds the
  name, diff, meta and expectations the run scored.
- `eval_dataset_versions` (`:126-135`): one row per agent.

Deleting a case leaves its results in past runs: `case_id` becomes null and the snapshot remains
(`server/src/db/schema/eval.ts:102`). Deleting the agent removes its cases, versions and runs by cascade
(`server/src/db/schema/eval.ts:67-69`, `:132`).

Migration `0016_legal_psynapse.sql` adds the tables and columns; `0017_keen_hardball.sql` drops the earlier per-case
columns `case_id`, `actual_output` and `pass` from `eval_runs`
(`server/src/db/migrations/0017_keen_hardball.sql:1-4`). Migrations are not applied on boot: run `pnpm db:migrate`.

## Seed

`pnpm db:seed` inserts eight curated cases for the agent named `Security Reviewer`, matched by agent and name, so a
re-run adds nothing; the dataset version is bumped once when something was inserted
(`server/src/db/seed.ts` calls `seedEvalCases`; `server/src/db/seed-eval-cases.ts:14`, `:28`, `:223-264`).
