## Development Plan — Eval Pipeline (regression set for review agents)
Spec: `docs/specs/SPEC-05-eval-pipeline.md` (approved, 0 `[NEEDS CLARIFICATION]`; Q1–Q6 resolved) · Branch `feat/eval-pipeline` @ `e2139ba` (from main) · Modules: contracts (both `vendor/shared`), reviewer-core, server, client, e2e
**Goal:** Users turn judged findings into eval cases (or write them by hand) and run an agent on a frozen snapshot of its cases. Code scores each run on recall, precision and citation accuracy, with no LLM, and stores the config, dataset version and cost. Runs can be compared in the agent's Evals tab and on an Eval Dashboard. `cd server && pnpm verify:l06` checks all of this without a model, network or Docker.
**Scope:** In: AC-1…AC-70 · Out: everything listed as a Non-goal in the spec (LLM judge, Promote, trend charts, single-case run, Files tab, skill-owned cases, cancel, `evals/` lab package). Architecture and security review are done by separate agents.
**Migrations: 2 generated (S2 adds, S3 drops).** The user then runs `cd server && pnpm db:migrate && pnpm db:seed`; agents cannot run `db:migrate` (root INSIGHTS).

### AC coverage
| AC | Steps | Verify | Tests (Test plan) |
|---|---|---|---|
| AC-1, AC-2 | S12 | unit | `FindingCard.test.tsx` |
| AC-3 | S7, S8, S12 | unit, it | `eval-service.test.ts`, `eval.it.test.ts`, `FindingsPanel.eval.test.tsx` |
| AC-4, AC-6 | S5 | unit | `eval-domain.test.ts` |
| AC-5, AC-8 | S5, S11 | unit | `eval-domain.test.ts`, `EvalCaseEditor.test.tsx` |
| AC-7 | S7, S8, S12 | unit, it | `eval-service.test.ts`, `eval.it.test.ts`, `FindingsPanel.eval.test.tsx` |
| AC-9 | S5, S6, S8, S11 | unit, it | `eval-domain.test.ts`, `eval.it.test.ts`, `EvalCaseEditor.test.tsx` |
| AC-10, AC-11, AC-12 | S11 | unit | `EvalCaseEditor.test.tsx`, `EvalCaseEditor/helpers.test.ts` |
| AC-13 | S8, S11, S13 | unit, it | `EvalCaseEditor.test.tsx`, `CaseList.test.tsx`, `eval.it.test.ts` |
| AC-14 | S5, S8 | unit, it | `eval-domain.test.ts`, `eval.it.test.ts` |
| AC-15 | S5 | unit | `eval-domain.test.ts` |
| AC-16 | S6, S8, S13 | it (+unit dialog) | `eval.it.test.ts`, `CaseList.test.tsx` |
| AC-17 | S7, S8, S13 | unit, it | `eval-service.test.ts`, `EvalsTab.test.tsx`, `eval.it.test.ts` |
| AC-18, AC-21, AC-24 | S5, S6, S8 | it | `eval.it.test.ts` |
| AC-19, AC-68 | S7 | unit | `eval-snapshot.test.ts` |
| AC-20 | S7, S8 | unit, it | `eval-service.test.ts`, `eval.it.test.ts` |
| AC-22, AC-23 | S7 | unit | `eval-service.test.ts` |
| AC-25, AC-26 | S6, S7, S8 | unit, it | `eval-service.test.ts`, `eval.it.test.ts` |
| AC-27, AC-29 | S5, S13 | unit | `eval-domain.test.ts`, `RunHistory.test.tsx`, `MetricCards.test.tsx` |
| AC-28 | S4, S7 | unit | `reviewer-core/test/run.test.ts`, `eval-service.test.ts` |
| AC-30, AC-65 | S6, S7, S8 | it | `eval.it.test.ts` |
| AC-31, AC-41 | S4, S7 | unit | `eval-score.test.ts`, `eval-service.test.ts` |
| AC-32, AC-33, AC-34, AC-35, AC-36, AC-37, AC-39, AC-40 | S4 | unit | `eval-score.test.ts` |
| AC-38 | S4, S10 | unit | `eval-score.test.ts`, `lib/eval-format.test.ts` |
| AC-42 | S10, S13 | unit | `lib/hooks/evals.test.tsx`, `RunHistory.test.tsx` |
| AC-43, AC-44, AC-45, AC-46, AC-47, AC-48 | S13 | unit | `MetricCards.test.tsx`, `CaseList.test.tsx`, `RunHistory.test.tsx`, `RunDetail.test.tsx` |
| AC-49, AC-50, AC-51, AC-52, AC-53, AC-55, AC-56 | S5, S14 | unit | `eval-domain.test.ts`, `CompareView.test.tsx`, `CompareView/helpers.test.ts` |
| AC-54 | S5, S8 | unit, it | `eval-domain.test.ts`, `eval.it.test.ts` |
| AC-57 | S10, S15, S16 | unit, e2e | `app-shell/helpers.test.ts`, flow `15-eval-dashboard` |
| AC-58, AC-59, AC-60, AC-61 | S7, S15 | unit | `EvalDashboardView.test.tsx`, `eval-service.test.ts` |
| AC-62 | S9 | unit, it | `eval-fixtures.test.ts`, `eval.it.test.ts` |
| AC-63, AC-64 | S9 | unit | `eval-fixtures.test.ts` |
| AC-66 | S9, S17 | manual | `pnpm verify:l06` with no key, no network, no Docker |
| AC-67 | S1, S9 | unit | `eval-contract-copies.test.ts` |
| AC-69 | S9 | unit | `eval-sensitivity.test.ts` |
| AC-70 | S17 | manual | three real runs + compare view recorded in the PR |

### Context used
- **server INSIGHTS:**
  - Two-step `db:generate` → S2/S3.
  - Use `StructuredRequest.signal` for deadlines → per-case 120 s abort through `ReviewInput.signal` (S4).
  - Rate limit on every route that can reach a model → POST eval-runs.
  - `.nullish()` body for bodyless POSTs.
  - Advisory-lock "start unless active" (`reviews/repository/run.repo.ts:124-149`) → AC-21.
  - Seeded agents have no `agent_versions` v1 → the config snapshot is stored on the run.
  - Write terminal status after the artefacts → AC-26.
  - `*.it` tests use `MockSecretsProvider({})`.
  - A gated LLM mock for in-flight runs → V5.
  - `text enum` needs a `check()` → status columns.
  - `package.json` is not skip-worktree.
  - `lint:arch` does not check `index.ts` re-exports → `eval/domain.ts` imports no module `index.ts`.
- **client INSIGHTS:**
  - `import type` only from `@devdigest/shared`.
  - Error toasts come from the global `MutationCache` (no local toast, AC-7).
  - `fireEvent` (no user-event).
  - Mock hooks by `@/` alias.
  - `Tabs` renders buttons.
  - Contract limits are mirrored locally with `typeof`.
- **reviewer-core INSIGHTS:**
  - Grounding never trusts model `kind` → eval calls `reviewPullRequest`, which grounds with no `fullFileKinds` (`reviewer-core/src/review/run.ts:224`, AC-41).
- **Root INSIGHTS:**
  - After a reviewer-core export change, run `verify.mjs server --full` (S4).
  - Contracts drift → R2.
  - plan-verifier cannot run `.it` → the main session runs `--it`.
- **Git:**
  - No earlier eval implementation: `git log -S evalCases` and `-S eval_runs` hit only the snapshot (`587c46a`) and unrelated commits.
  - `e07efea` touched no eval files.
  - No eval nav item has ever existed (`git log -S 'key: "eval"' -- client/src/vendor/ui/nav.ts` is empty).
  - The existing `Eval*` contracts have no consumers except `server/test/contracts.test.ts:21,201-211`.
- **Docs:** `server/docs/api-contracts.md`, `reviewer-core/docs/pipeline.md` and `*/insights/gotchas.md` named in `CLAUDE.md` do not exist; I used the `INSIGHTS.md` files and `server/README.md` instead.

### Constraints
- **New server module `server/src/modules/eval/`, file by ring:**
  - `domain.ts` + `constants.ts`: Domain.
  - `ports.ts`, `service.ts`: Application; narrow deps, no `Container`.
  - `repository.ts` + `repository/{case,run,source}.repo.ts`: Infrastructure.
  - `routes.ts`: HTTP; Zod params/body/response on every route.
  - `module.ts`: Composition; one service per Container in a WeakMap, as in `brief/module.ts:16-40`.
  - `index.ts`: public API, exporting only `reapInterruptedEvalRuns`.
  - Must pass `pnpm lint:arch` without growing the baseline.
- **Pure scoring** lives in `reviewer-core/src/eval/score.ts`; no I/O.
- **Parsing diffs:** the service gets `parseDiff` injected from `module.ts`. The application ring may not import `adapters/git/diff-parser.ts`.
- **Contracts:** `contracts/eval.ts` is byte-identical in both copies. Remove the old eval shapes from both copies of `eval-ci.ts` and `knowledge.ts`; leave the other drift in those files alone.
- **Schema:** edit `server/src/db/schema/eval.ts` and run `pnpm db:generate`. Adds and drops go in separate generates. Never hand-edit SQL.
- **Client:**
  - The case editor is shared by 2 routes → `src/components/evals/EvalCaseEditor/`.
  - Evals tab: `app/agents/[id]/_components/AgentEditor/_components/EvalsTab/`.
  - Dashboard: `app/eval/page.tsx` (no `"use client"`) → `_components/EvalDashboardView/`.
  - Data only through `@/lib/hooks/evals` with an `evalKeys` factory.
  - Strings in `messages/en/eval.json`; UI from `@devdigest/ui`; CSS variables only.
- **Fixtures:** no string matches the AC-64 patterns; never copy mockup 06's key.

### Skill map
| Step | Files | Skills the implementer must load |
|---|---|---|
| S1 | `server/src/vendor/shared/contracts/{eval,eval-ci,knowledge}.ts`, `server/src/vendor/shared/index.ts` | zod, onion-architecture |
| S1 | `client/src/vendor/shared/contracts/{eval,eval-ci,knowledge}.ts`, `client/src/vendor/shared/index.ts` | zod, frontend-ui-architecture |
| S2, S3 | `server/src/db/schema/eval.ts`, `server/src/db/schema.ts` | onion-architecture, drizzle-orm-patterns, postgresql-table-design |
| S2, S3 | `server/src/db/migrations/*.sql` (generated) | postgresql-table-design |
| S4 | `reviewer-core/src/eval/score.ts`, `reviewer-core/src/review/run.ts`, `reviewer-core/src/index.ts` | typescript-expert |
| S5 | `server/src/modules/eval/{domain,constants}.ts` | onion-architecture |
| S6 | `server/src/modules/eval/repository.ts`, `server/src/modules/eval/repository/*.repo.ts` | onion-architecture, drizzle-orm-patterns |
| S6 | `server/src/modules/eval/ports.ts` | onion-architecture |
| S6 | `server/src/platform/errors.ts` | onion-architecture, fastify-best-practices |
| S7 | `server/src/modules/eval/{service,module,index}.ts` | onion-architecture |
| S7 | `server/src/app.ts` | onion-architecture, fastify-best-practices |
| S8 | `server/src/modules/eval/routes.ts` | onion-architecture, fastify-best-practices |
| S8 | `server/src/modules/index.ts` | onion-architecture |
| S9 | `server/src/db/seed.ts`, `server/src/db/seed-eval-cases.ts` | onion-architecture, drizzle-orm-patterns |
| S10 | `client/src/lib/hooks/evals.ts` | frontend-ui-architecture, react-best-practices |
| S10 | `client/src/lib/eval-format.ts`, `client/src/vendor/ui/nav.ts` | frontend-ui-architecture |
| S10 | `client/src/lib/hooks/evals.test.tsx`, `client/src/lib/eval-format.test.ts`, `client/src/components/app-shell/helpers.test.ts` | frontend-ui-architecture, react-testing-library (+ react-best-practices for `.tsx`) |
| S11, S12 | `client/src/components/**/*.tsx` | frontend-ui-architecture, react-best-practices |
| S11, S12 | `client/src/components/**/*.ts` (`helpers`, `styles`, `index`) | frontend-ui-architecture |
| S12–S15 | `client/src/app/**/*.tsx` | frontend-ui-architecture, react-best-practices, next-best-practices |
| S12–S15 | `client/src/app/**/*.ts` | frontend-ui-architecture, next-best-practices |
| S11–S15 | `client/**/*.test.{ts,tsx}` | frontend-ui-architecture, react-testing-library (+ react-best-practices for `.tsx`, + next-best-practices under `src/app/`) |
| S4–S9 tests | `server/test/eval-*.test.ts`, `server/test/helpers/eval-fakes.ts`, `reviewer-core/test/run.test.ts` | none (no routing rule) |
| S9, S10, S13 | `server/package.json`, `client/messages/en/*.json` | none |
| S16 | `e2e/specs/15-eval-dashboard.flow.json` | none |

### Steps
**S1 [contracts] Eval contracts in a new byte-identical file** · Depends on: —
- Files:
  - create `server/src/vendor/shared/contracts/eval.ts`, `client/src/vendor/shared/contracts/eval.ts`
  - modify `{server,client}/src/vendor/shared/contracts/eval-ci.ts`, `{server,client}/src/vendor/shared/contracts/knowledge.ts`, `{server,client}/src/vendor/shared/index.ts`, `server/test/contracts.test.ts`
- Covers: AC-67 · technical — the spec's Contracts shapes that every later step uses
- Change:
  - `eval.ts` defines every shape in spec §Contracts: `EvalExpectationKind`, `EvalExpectation`, `EvalCaseMeta`, `EvalCaseInput`, `EvalCase`, `EvalCaseDraft`, `EvalRunStatus`, `EvalRunConfig`, `EvalRunMetrics`, `EvalRunSummary`, `EvalFindingClass`, `EvalCaseResult`, `EvalRunDetail`, `EvalRunComparison`, `EvalDashboard`. Also add the limit constants (`EVAL_DIFF_MAX = 100_000`, `EVAL_EXPECTATIONS_MAX = 50`, `EVAL_NAME_MAX = 80`, `EVAL_META_TITLE_MAX = 300`, `EVAL_META_BODY_MAX = 20_000`, `EVAL_CASES_PER_AGENT_MAX = 200`) and the request schemas `EvalRunsQuery {limit ≤ 50}` and `EvalCompareQuery {base, head}`.
  - Severity and category come from `./findings.js` (`Severity`, `FindingCategory`).
  - `end_line` refine: `≥ start_line`.
  - Remove the old eval section from `eval-ci.ts` (`:15-89`) and its imports `EvalRun`/`EvalOwnerKind` (`:3`). Remove `knowledge.ts:135-170`. Make identical edits in both copies.
  - Add `export * from './contracts/eval.js'` to both `index.ts` files and update the doc comment.
  - `contracts.test.ts`: replace the `EvalRun.parse` case with `EvalRunSummary` and `EvalExpectation` parses (including `end_line < start_line` rejected).
- Acceptance: `diff server/src/vendor/shared/contracts/eval.ts client/src/vendor/shared/contracts/eval.ts` prints nothing. `grep -rn "EvalPerTrace\|EvalRunRecord\|EvalTrendPoint" server/src client/src` finds nothing. Both packages typecheck.
- Anchors: `server/src/vendor/shared/contracts/eval-ci.ts:1-3,15-89` · `server/src/vendor/shared/contracts/knowledge.ts:135-170` · `server/src/vendor/shared/index.ts:7,17-27` · `server/src/vendor/shared/contracts/findings.ts:11,22` (Severity, FindingCategory) · `server/test/contracts.test.ts:21,201-211`
- Verify: `node .claude/agents/scripts/verify.mjs server --related server/src/vendor/shared/contracts/eval.ts server/test/contracts.test.ts` · `node .claude/agents/scripts/verify.mjs client --related client/src/vendor/shared/contracts/eval.ts` · the `diff` above

**S2 [server] Schema step 1: additions only, then generate** · Depends on: S1
- Files: modify `server/src/db/schema/eval.ts`, `server/src/db/schema.ts` · generated `server/src/db/migrations/0016_*.sql` + meta
- Covers: technical — storage for cases, runs, results and dataset versions (adds only, so no rename prompt)
- Change:
  - **`eval_cases`:** add
    - `source` text NOT NULL default `'manual'` with a check (`finding|manual|fixture`);
    - `source_finding_id` uuid → `findings.id` ON DELETE SET NULL, with a unique index;
    - `created_at` and `updated_at` timestamptz NOT NULL default now();
    - an index on `(workspace_id, owner_kind, owner_id)`.
  - **`eval_runs`:** add
    - `workspace_id` uuid NOT NULL → workspaces, cascade;
    - `agent_id` uuid NOT NULL → agents, cascade;
    - `status` text NOT NULL with a check (`running|completed|partial|failed`);
    - `config` jsonb NOT NULL, `dataset_version` int NOT NULL, `dataset_hash` text NOT NULL, `metrics` jsonb;
    - `cost_complete` bool NOT NULL default true;
    - `progress_done` and `progress_total` int NOT NULL default 0;
    - `finished_at` timestamptz, `error` text;
    - indexes on `(agent_id, ran_at)` and `(workspace_id, ran_at)`.
    - Keep `ran_at` (the run start, exposed as `started_at`), `recall`, `precision`, `citation_accuracy`, `duration_ms` and `cost_usd` (run level).
  - **New `eval_run_results`:**
    - `id`;
    - `run_id` → eval_runs, cascade, with an index;
    - `case_id` → eval_cases, ON DELETE SET NULL, with an index;
    - `position` int, with a unique index on `(run_id, position)`;
    - `case_snapshot` jsonb NOT NULL (name, diff, meta, expectations);
    - `status` text NOT NULL with a check (`pending|scored|error`);
    - `pass` bool; `findings`, `dropped` and `expectations` jsonb;
    - `recall`, `precision` double; `invalid_citations` int;
    - `cost_usd` double, `duration_ms` int, `error` text.
  - **New `eval_dataset_versions`:** `agent_id` PK → agents, cascade; `workspace_id`; `version` int NOT NULL default 0.
  - Export the new tables from `schema.ts`.
  - Run `cd server && pnpm db:generate` and check that exactly one new `.sql` file appears (server INSIGHTS: the exit code is not trustworthy).
- Acceptance: the new migration contains only CREATE TABLE, ADD COLUMN and CREATE INDEX statements (no DROP); typecheck passes.
- Anchors: `server/src/db/schema/eval.ts:7-20` (evalCases) · `server/src/db/schema/eval.ts:22-35` (evalRuns) · `server/src/db/schema.ts:38,76-77` (eval exports) · `server/src/db/schema/reviews.ts:46-74` (findings FK target) · `server/src/db/schema/agents.ts:8-36`
- Verify: `node .claude/agents/scripts/verify.mjs server --related server/src/db/schema/eval.ts` + `pnpm db:generate` output check

**S3 [server] Schema step 2: drops only, then generate** · Depends on: S2
- Files: modify `server/src/db/schema/eval.ts` · generated `server/src/db/migrations/0017_*.sql`
- Covers: technical — `eval_runs` becomes one row per run (no per-case columns)
- Change: remove `caseId`, `actualOutput` and `pass` from `evalRuns`, then run `pnpm db:generate` (drops only, so no prompt).
- Acceptance: `0017` holds only `DROP COLUMN` / FK drop statements for those three columns; `pnpm db:generate` run again says "No schema changes".
- Anchors: `server/src/db/schema/eval.ts:22-35`
- Verify: `node .claude/agents/scripts/verify.mjs server --related server/src/db/schema/eval.ts`

**S4 [reviewer-core] Pure scorer and a per-call abort for the engine** · Depends on: S1
- Files:
  - create `reviewer-core/src/eval/score.ts`, `server/test/eval-score.test.ts`
  - modify `reviewer-core/src/review/run.ts`, `reviewer-core/src/index.ts`, `reviewer-core/test/run.test.ts`
- Covers: AC-28, AC-31, AC-32, AC-33, AC-34, AC-35, AC-36, AC-37, AC-38, AC-39, AC-40, AC-41
- Change:
  - `normaliseEvalPath` strips one leading `./`, `a/` or `b/`.
  - `overlaps(f, e)` follows the spec's Definitions.
  - `scoreCase({ expectations, raw, grounded }) → CaseScore` follows the spec's Scoring rule 1–6: classes, expectation outcomes (`matched|missed|violated|clear`), pass, per-case recall/precision, and `invalid_citations = raw − grounded`.
  - `aggregateRunMetrics(results)` sums over scored cases only, uses `null` for 0/0, and excludes `error` cases (they count in `cases_errored`).
  - No provider parameter anywhere.
  - Add `signal?: AbortSignal` to `ReviewInput` and forward it into `completeStructured`.
  - Export `buildLineIndex` and the eval functions from `index.ts`.
- Acceptance:
  - V1–V3 tests pass: same file with overlapping lines matches; a different file, adjacent lines or no overlap does not; a must_not_flag hit lowers precision and fails the case; duplicate; unexpected; expect-clean pass and fail; `null` ratios; invalid citations counted even when they would have matched; determinism (same input twice gives deep-equal output).
  - A perf test shows 100 cases × 50 findings score in under 50 ms.
  - `run.test.ts` shows the stub receives `signal`.
- Anchors: `reviewer-core/src/review/run.ts:50-114` (ReviewInput) · `reviewer-core/src/review/run.ts:201-208` (completeStructured call) · `reviewer-core/src/review/run.ts:224` (grounding without fullFileKinds) · `reviewer-core/src/grounding.ts:39-54` (buildLineIndex) · `reviewer-core/src/grounding.ts:94-96` (min/max, lo < 1) · `reviewer-core/src/index.ts:86-94` (grounding exports) · `server/test/grounding.test.ts:1-8` (server test of engine code, pattern)
- Verify: `node .claude/agents/scripts/verify.mjs reviewer-core --related reviewer-core/src/eval/score.ts reviewer-core/src/review/run.ts` then `node .claude/agents/scripts/verify.mjs server --full` (root INSIGHTS)

**S5 [server] Eval domain: drafts, validation, hashes, status, cost, compare** · Depends on: S3, S4
- Files: create `server/src/modules/eval/domain.ts`, `server/src/modules/eval/constants.ts`, `server/test/eval-domain.test.ts`
- Covers: AC-4, AC-5, AC-6, AC-8, AC-9, AC-14, AC-15, AC-18, AC-24, AC-27, AC-29, AC-49, AC-50, AC-51, AC-52, AC-53, AC-54
- Change:
  - **`buildDraft(src: {finding, agent, prTitle, prBody, filePatch, existingCaseId})`:**
    - kind comes from accepted or dismissed (neither → `ValidationError`);
    - kebab-case name, at most 60 chars;
    - the single-file diff is the `diff --git/---/+++` header plus the patch, as in `diffFromPrFiles`;
    - warning `range_outside_diff`;
    - `requires_confirmation` for dismissed findings.
    - The service throws the 422s for a missing agent or patch.
  - **`validateCaseInput(input, diff: UnifiedDiff)`:** limits; a must_find that misses every hunk → 422 naming `expectations[i]`; a must_find overlapping a must_not_flag → 422 naming both indexes. Use reviewer-core `buildLineIndex` and `overlaps`.
  - **Hashes:** `datasetHash(cases)` is sha256 over canonical JSON; `promptSha256`; `buildConfigSnapshot(agent, skills)` produces `{id, name, version, body_sha256}`.
  - **`runStatus(results)` and `runCost(results)`:** sum of the known costs; `cost_complete = false` if any is null.
  - **`compareRuns(base, head)`:** order older → newer; deltas; `same_dataset`; `config_diff` (prompt pair only when the prompts differ; skills added, removed or version changed); `case_changes` for cases present in both runs; 422 for different agents or a non-finished run.
  - **Constants:** concurrency 2, deadline 120 000 ms, history limit 50, dashboard limit 20.
- Acceptance: unit tests cover V7 (draft) and V8 (validation, limits), V11 (status: `completed|partial|failed`, cost `≥` flag), dataset hash stability under key order, and compare cases including different datasets and partial runs.
- Anchors: `server/src/modules/reviews/diff-loader.ts:33-44` (header shape to copy) · `server/src/db/schema/pulls.ts:36-51` (`pr_files.patch`) · `server/src/modules/skills/domain.ts:266-274` (`PromptSkillCandidate` incl. body, version)
- Verify: `node .claude/agents/scripts/verify.mjs server --related server/src/modules/eval/domain.ts server/test/eval-domain.test.ts`

**S6 [server] Ports and Drizzle repository** · Depends on: S5
- Files: create `server/src/modules/eval/ports.ts`, `server/src/modules/eval/repository.ts`, `server/src/modules/eval/repository/case.repo.ts`, `server/src/modules/eval/repository/run.repo.ts`, `server/src/modules/eval/repository/source.repo.ts` · modify `server/src/platform/errors.ts`
- Covers: AC-9, AC-16, AC-18, AC-21, AC-24, AC-25, AC-26, AC-30, AC-65
- Change:
  - The port is `EvalRepository`. Every method is workspace-scoped and returns contract or domain types; no rows leave the repository.
  - **`case.repo`:** list, get, create, update and delete. Each write also upserts `eval_dataset_versions.version + 1` in the same transaction. Create returns a duplicate `source_finding_id` as `AppError('eval_case_duplicate_source')`.
  - **`source.repo`:** reads `findings ⋈ reviews ⋈ pull_requests ⋈ pr_files(path = finding.file)` for a finding in the workspace, plus the existing case id for that finding.
  - **`run.repo` `startRunWithSnapshot(ws, agentId, prepare)`:**
    - in one transaction, take `pg_advisory_xact_lock(hashtextextended('eval:'||agentId, 0))`;
    - an active run → `{active: id}`; zero cases → `{empty}`;
    - otherwise read the cases and the dataset version, call `prepare(cases, version)` (pure) to get config and hash, then insert the `running` run and one `pending` result row per case with `case_snapshot`.
  - **Other `run.repo` methods:**
    - `loadSnapshot(runId)`;
    - `saveCaseResult` (result row, then `progress_done + 1`);
    - `finishRun` (metrics, cost and duration, then status, in that order);
    - `failRun`;
    - `listRuns(agent, limit)`, `getRunDetail`, `dashboard` (agents with at least 1 case, their latest run, 20 recent runs);
    - `reapRunning()`, which sets `failed` with "interrupted by server restart".
  - **Errors:** `STATUS_BY_CODE` gets `eval_run_active: 409`, `eval_case_duplicate_source: 409`, `eval_no_cases: 422`, `eval_draft_unavailable: 422`.
- Acceptance:
  - Typecheck and `lint:arch` pass.
  - The repository's public methods expose no `$inferSelect` types.
  - The behaviour is checked in S8's `.it` test.
- Anchors: `server/src/modules/reviews/repository/run.repo.ts:124-149` (advisory lock pattern) · `server/src/modules/brief/repository.ts:3,23` (`DbOrTx` constructor) · `server/src/platform/errors.ts:48-54` (STATUS_BY_CODE) · `server/src/db/schema/reviews.ts:20-44` (reviews.agent_id)
- Verify: `node .claude/agents/scripts/verify.mjs server --related server/src/modules/eval/repository.ts server/src/modules/eval/ports.ts server/src/platform/errors.ts` + `cd server && pnpm lint:arch`

**S7 [server] Eval service, composition, boot reaper** · Depends on: S6
- Files: create `server/src/modules/eval/service.ts`, `server/src/modules/eval/module.ts`, `server/src/modules/eval/index.ts`, `server/test/eval-service.test.ts`, `server/test/eval-snapshot.test.ts`, `server/test/helpers/eval-fakes.ts` · modify `server/src/app.ts`
- Covers: AC-3, AC-7, AC-17, AC-19, AC-20, AC-22, AC-23, AC-25, AC-26, AC-28, AC-30, AC-31, AC-41, AC-58, AC-59, AC-65, AC-68
- Change:
  - **Deps:** `EvalService({ repo, agents: EvalAgentSource, llm: (provider) => Promise<LLMProvider>, parseDiff, countTokens, log })`.
    - `EvalAgentSource` is built in `module.ts` from `container.agentsRepo.getById` and `promptSkills`, with rows mapped to a domain `EvalAgentConfig` there.
    - Skills go through `preparePromptSkills` from `skills/index.ts`.
  - **Use cases:** `draftFromFinding` persists nothing; then case CRUD (validate with the parsed diff); `listRuns`; `getRun`; `compare`; `dashboard`; `reapInterrupted`.
  - **`startRun`:**
    - an agent in another workspace → 404; `{empty}` → `AppError('eval_no_cases')`; `{active}` → `AppError('eval_run_active', 'An eval run is already running: <id>')`;
    - returns the summary right away and fires `execute(runId)` without awaiting it, the same way `executeRuns` is fired.
  - **`execute`:**
    - resolve the provider first; a `ConfigError` → `failRun` before any case runs (AC-22);
    - read only `loadSnapshot(runId)`;
    - run at most 2 cases at a time;
    - per case, call `reviewPullRequest({ systemPrompt, model, strategy, skills, diff: parseDiff(case.diff), prDescription: meta.pr_body, task: meta.pr_title, llm, signal })` with a 120 s `AbortController`. Do not pass memory, specs, repoMap, callers or intent (AC-23).
    - `raw = review.findings + dropped`; then `scoreCase`, then `saveCaseResult`;
    - a case error → `error` result, and the run continues;
    - at the end, `aggregateRunMetrics` → `finishRun`;
    - any persistence failure (for example the agent was deleted) is caught and logged, and never crashes the process.
  - **`index.ts`:** exports `reapInterruptedEvalRuns(container)`. `app.ts` awaits it next to the review reaper.
  - **Test fakes:** an in-memory `EvalRepository` that copies on `startRunWithSnapshot`, and a gated, scripted `LLMProvider` (subclass of `MockLLMProvider`).
- Acceptance:
  - **V5 (`eval-snapshot.test.ts`):** hold the LLM on case 1, update case 1, delete case 2, release; the results use the original diffs and expectations and still include case 2.
  - **V4:** a spy provider records exactly one call per case and none during scoring.
  - **Other `eval-service.test.ts` checks:** missing key → `failed`; one case times out (fake timers) → `partial`; status is set only after metrics; the prompt has a skills block and no `Project context`, `Derived intent` or `Repo map`; draft 422s.
- Anchors: `server/src/modules/reviews/run-executor.ts:182-186` (`container.llm` throws on a missing key) · `server/src/modules/reviews/run-executor.ts:224-254` (reviewPullRequest call to mirror, minus the context slots) · `server/src/modules/reviews/run-executor.ts:507-514` (`loadPromptSkills`) · `server/src/modules/brief/module.ts:16-40` (WeakMap composition) · `server/src/app.ts:81-86` (boot reaper) · `server/src/modules/skills/domain.ts:315-327`
- Verify: `node .claude/agents/scripts/verify.mjs server --related server/src/modules/eval/service.ts server/src/modules/eval/module.ts server/src/app.ts server/test/eval-service.test.ts server/test/eval-snapshot.test.ts` + `pnpm lint:arch`

**S8 [server] Routes and integration test** · Depends on: S7
- Files: create `server/src/modules/eval/routes.ts`, `server/test/eval.it.test.ts` · modify `server/src/modules/index.ts`
- Covers: AC-3, AC-7, AC-9, AC-13, AC-14, AC-16, AC-17, AC-18, AC-20, AC-21, AC-24, AC-25, AC-26, AC-30, AC-54, AC-62, AC-65
- Change:
  - Add the 9 routes from spec §Routes, each with `params`, `querystring`, `body` and `response` schemas from `contracts/eval.ts`.
  - Bodyless POSTs: no body schema, the same as `brief/routes.ts`.
  - `POST /agents/:id/eval-runs` returns 202 with `config.rateLimit {max: 10, timeWindow: '1 minute'}`.
  - DELETE returns 204.
  - Register `evals` in the module registry.
- Acceptance: `eval.it.test.ts` uses testcontainers, `MockSecretsProvider({})` and a gated LLM, and checks:
  - migrations apply;
  - draft returns 200 and writes no rows; draft returns 422 for an agent-less review;
  - create returns 201, a duplicate source returns 409, a range outside the hunks returns 422;
  - delete bumps the dataset version and leaves past results;
  - a run with zero cases returns 422; while one run is held, a second POST returns 409 with the id;
  - the run row holds config, dataset version and hash, and results are stored before status;
  - reaping works through `buildApp`;
  - the seed run twice gives no duplicate cases;
  - no new `agent_runs`, `reviews`, `findings` or `run_traces` rows;
  - compare of two different agents returns 422;
  - another workspace's ids return 404.
  - Without Docker the suite is skipped.
- Anchors: `server/src/modules/brief/routes.ts:14-38` (route shape, rate limit) · `server/src/modules/index.ts:1-19` (imports) · `server/src/modules/index.ts:34-52` (registry)
- Verify: `node .claude/agents/scripts/verify.mjs server --related server/src/modules/eval/routes.ts server/src/modules/index.ts` · main session: `node .claude/agents/scripts/verify.mjs server --full --it` (check 0 skipped)

**S9 [server] Curated fixtures, sensitivity test, contract-copy test, `verify:l06`** · Depends on: S8
- Files: create `server/src/db/seed-eval-cases.ts`, `server/test/eval-fixtures.test.ts`, `server/test/eval-sensitivity.test.ts`, `server/test/eval-contract-copies.test.ts` · modify `server/src/db/seed.ts`, `server/package.json`
- Covers: AC-62, AC-63, AC-64, AC-66, AC-67, AC-69
- Change:
  - **`EVAL_FIXTURES`:** at least 8 cases for "Security Reviewer":
    - at least 5 with must_find (hard-coded key, SQL string concatenation, command injection, SSRF fetch of a user URL, path traversal);
    - at least 2 with must_not_flag (a test-only dummy token in `*.test.ts`, a parameterised query);
    - at least 1 expect-clean (a pure refactor);
    - each is a small one-file diff with expectations covering the full statement range;
    - key-shaped values use a non-matching prefix (`demo_live_…`).
  - **`seedEvalCases(db, workspaceId)`:** idempotent by (agent, name), with `source: 'fixture'`; bumps the dataset version only when it inserts. `seed.ts` calls it after the agent loop.
  - **`eval-fixtures.test.ts` (V10):** counts and kinds; every must_find intersects a hunk (parsed diff + `buildLineIndex`); no fixture string matches any AC-64 regex.
  - **`eval-sensitivity.test.ts` (V9):**
    - the service and fakes from S7 run over `EVAL_FIXTURES`, with a scripted LLM keyed on the system prompt;
    - baseline: exact findings;
    - changed prompt: drops one must_find and adds one unexpected finding;
    - bad prompt: off-range citations and nothing on the must_find lines;
    - assert bad recall < baseline, bad `cases_passed` < baseline, and at least one metric differs between baseline and changed.
  - **`eval-contract-copies.test.ts` (V6):** `readFileSync` both `contracts/eval.ts` paths (relative to `__dirname`) and expect them byte-equal. A second test checks that `docs/specs/SPEC-05-eval-pipeline.md` exists.
  - **`server/package.json`:** `"verify:l06": "pnpm typecheck && vitest run test/eval-score.test.ts test/eval-domain.test.ts test/eval-service.test.ts test/eval-snapshot.test.ts test/eval-sensitivity.test.ts test/eval-fixtures.test.ts test/eval-contract-copies.test.ts"` (typecheck per Q3). The list has no `.it` files.
- Acceptance: `cd server && pnpm verify:l06` is green with no LLM key, network or Docker. `pnpm db:seed` run twice leaves exactly the same eval cases (checked in `eval.it.test.ts`).
- Anchors: `server/src/db/seed.ts:203-213` (Security Reviewer row) · `server/src/db/seed.ts:226-235` (agent loop, then `seedTestQualityReviewer`) · `server/package.json:8-14` (scripts) · `server/vitest.config.ts:15` (include `test/**/*.test.ts`)
- Verify: `cd server && pnpm verify:l06` · `node .claude/agents/scripts/verify.mjs server --related server/src/db/seed-eval-cases.ts server/src/db/seed.ts`

**S10 [client] Data hooks, formatters, strings, sidebar item** · Depends on: S1
- Files: create `client/src/lib/hooks/evals.ts`, `client/src/lib/hooks/evals.test.tsx`, `client/src/lib/eval-format.ts`, `client/src/lib/eval-format.test.ts` · modify `client/messages/en/eval.json`, `client/src/vendor/ui/nav.ts`, `client/src/components/app-shell/helpers.test.ts`
- Covers: AC-38, AC-42, AC-57
- Change:
  - **Query keys:** `evalKeys` factory (`all → agent(id) → cases | runs`, `run(id)`, `compare(base, head)`, `dashboard`).
  - **Hooks:** `useEvalCases`, `useCreateEvalCase`, `useUpdateEvalCase`, `useDeleteEvalCase`, `useEvalCaseDraft` (mutation), `useStartEvalRun`, `useEvalRuns(agentId)` and `useEvalRun(id)` with `refetchInterval: 2000` while any run is `running`, `useEvalCompare`, `useEvalDashboard`. Saves use `scope: { id: agentId }`.
  - **`eval-format`:** `formatRatio(null) → "—"`, `signedDelta` (adds an arrow glyph and a sign), `shortHash` (8 chars), `formatCost(cost, complete)` (prefixes "≥").
  - **`nav.ts`:** add `{ key: "eval", label: "Eval Dashboard", icon: "FlaskConical", href: "/eval" }` under SKILLS LAB.
  - **Strings:** add every new string to `eval.json`. Replace the `sk_live_...` diff placeholder with a neutral example.
- Acceptance: hook tests show polling stops at a terminal status; format tests show `null → "—"`; the helpers test shows `/eval` → `eval`.
- Anchors: `client/src/vendor/ui/nav.ts:30-43` · `client/src/components/app-shell/helpers.ts:29` · `client/messages/en/shell.json:24` · `client/messages/en/eval.json:47` · `client/src/lib/hooks/brief.ts:10-14` (key factory pattern) · `client/src/lib/api.ts:65-73`
- Verify: `node .claude/agents/scripts/verify.mjs client --related client/src/lib/hooks/evals.ts client/src/lib/eval-format.ts client/src/vendor/ui/nav.ts`

**S11 [client] Shared case editor modal** · Depends on: S10
- Files: create `client/src/components/evals/EvalCaseEditor/{EvalCaseEditor.tsx,EvalCaseEditor.test.tsx,helpers.ts,helpers.test.ts,styles.ts,index.ts}`
- Covers: AC-5, AC-8, AC-9, AC-10, AC-11, AC-12, AC-13
- Change:
  - `Modal` (focus trap, Escape) with: the agent name; a required Name field; Input tabs "Diff" (plain-text `Textarea`) and "PR meta"; an Expected output JSON editor.
  - `helpers.parseExpectations` returns "invalid JSON" or the first failing path. It is checked locally (no runtime `@devdigest/shared`) with limits mirrored via `typeof`.
  - "Finding skeleton" adds the first diff file at `start_line: 1`.
  - Confirmation checkbox when `requires_confirmation`.
  - The `range_outside_diff` warning text.
  - "Open existing case" when `existing_case_id` is set.
  - One create or update call; close on success.
- Acceptance: the component test covers each AC above, including Save disabled until the box is ticked, and exactly one mutation call.
- Anchors: n/a (new files only)
- Verify: `node .claude/agents/scripts/verify.mjs client --related client/src/components/evals/EvalCaseEditor/EvalCaseEditor.tsx client/src/components/evals/EvalCaseEditor/helpers.ts`

**S12 [client] FindingCard "Turn into eval case"** · Depends on: S11
- Files: modify `client/src/components/findings/FindingCard/FindingCard.tsx`, `client/src/components/findings/FindingCard/FindingCard.test.tsx`, `client/src/app/repos/[repoId]/pulls/[number]/_components/FindingsPanel/FindingsPanel.tsx`, `client/src/app/repos/[repoId]/pulls/[number]/_components/ReviewRunAccordion/ReviewRunAccordion.tsx` · create `client/src/app/repos/[repoId]/pulls/[number]/_components/FindingsPanel/FindingsPanel.eval.test.tsx`
- Covers: AC-1, AC-2, AC-3, AC-7
- Change:
  - `FindingCard` gets the optional prop `onTurnIntoEvalCase?: () => void`; the button renders only when the prop is set.
  - The button is disabled unless the finding is accepted or dismissed. The hint goes in `aria-describedby` and as visible tooltip text.
  - `ReviewRunAccordion` passes `evalEnabled={!!review.agent_id}`.
  - `FindingsPanel` owns `useEvalCaseDraft` and renders `EvalCaseEditor` with the draft. A 422 is toasted by the global `MutationCache` and the editor stays closed.
  - `UnmappedFindings` and `CodeLine` stay unchanged (they get no button).
- Acceptance: tests show no button without an agent; disabled with the hint for an undecided finding; a click → one draft request → the editor opens prefilled; a 422 → no editor.
- Anchors: `client/src/components/findings/FindingCard/FindingCard.tsx:27-43` (props) · `client/src/components/findings/FindingCard/FindingCard.tsx:100-121` (actions row) · `client/src/app/repos/[repoId]/pulls/[number]/_components/FindingsPanel/FindingsPanel.tsx:18-28` · `client/src/app/repos/[repoId]/pulls/[number]/_components/FindingsPanel/FindingsPanel.tsx:82-91` · `client/src/app/repos/[repoId]/pulls/[number]/_components/ReviewRunAccordion/ReviewRunAccordion.tsx:150-155`
- Verify: `node .claude/agents/scripts/verify.mjs client --related <the modified files>`

**S13 [client] Evals tab: metrics, cases, history, run detail** · Depends on: S11
- Files:
  - modify `client/src/app/agents/[id]/_components/AgentEditor/constants.ts`, `client/src/app/agents/[id]/_components/AgentEditor/AgentEditor.tsx`, `client/messages/en/agents.json`
  - create `client/src/app/agents/[id]/_components/AgentEditor/_components/EvalsTab/{EvalsTab.tsx,EvalsTab.test.tsx,helpers.ts,helpers.test.ts,styles.ts,index.ts}` and `…/EvalsTab/_components/{MetricCards,CaseList,RunHistory,RunDetail}/` (each folder has its component, test and index)
- Covers: AC-13, AC-16, AC-17, AC-27, AC-29, AC-42, AC-43, AC-44, AC-45, AC-46, AC-47, AC-48
- Change:
  - Add the tab `{ key: "evals", labelKey: "editor.tabs.evals", icon: "FlaskConical" }`.
  - **`EvalsTab`:** "Run evals" button and "New case" (opens `EvalCaseEditor`).
  - **`MetricCards`:** latest `completed` or `partial` run vs the previous one, with a signed delta and an arrow; "metrics over N of M cases" for partial.
  - **`CaseList`:** name, expectation summary, last-run outcome ("expected X, got Y", error, "not in last run"), edit, and delete with a confirm dialog.
  - **`RunHistory`:** at most 50 rows with model, version, short prompt hash, dataset version and cost (≥ when incomplete); the running row on top showing "Running k/N"; checkboxes labelled "Select run v7" (only finished runs are selectable); Compare enabled at exactly 2.
  - **`RunDetail`:** expectation outcomes, classified findings and dropped citations with reasons, all as plain text.
  - **Helpers:** `latestFinished`, `caseOutcome`, `selectableRun`.
- Acceptance: component tests cover each listed AC.
- Anchors: `client/src/app/agents/[id]/_components/AgentEditor/constants.ts:10-16` · `client/src/app/agents/[id]/_components/AgentEditor/AgentEditor.tsx:32-41` (TabBody switch) · `client/src/app/agents/[id]/page.tsx:25-30` (`?tab=` handling)
- Verify: `node .claude/agents/scripts/verify.mjs client --related <the created and modified files>`

**S14 [client] Compare view** · Depends on: S13
- Files: create `client/src/app/agents/[id]/_components/AgentEditor/_components/EvalsTab/_components/CompareView/{CompareView.tsx,CompareView.test.tsx,helpers.ts,helpers.test.ts,styles.ts,index.ts}` · modify `client/src/app/agents/[id]/_components/AgentEditor/_components/EvalsTab/EvalsTab.tsx` (created in S13)
- Covers: AC-49, AC-50, AC-51, AC-52, AC-53, AC-55, AC-56
- Change:
  - `useEvalCompare`: show `old → new` with signed deltas for recall, precision, citation and cost.
  - `helpers.linePromptDiff`: LCS line diff with `-`/`+` prefixes plus colour.
  - Model, provider, strategy and skill differences.
  - Different-dataset warning that names both versions.
  - Flipped cases.
  - Scored counts when a run is partial.
  - No Promote button.
- Acceptance: tests per AC; the helper test covers the line diff.
- Anchors: `client/src/app/agents/[id]/_components/AgentEditor/AgentEditor.tsx:32-41` (the tab body that hosts EvalsTab; CompareView opens from EvalsTab's Compare button added in S13) · `client/src/lib/hooks/brief.ts:10-14` (key factory used by `useEvalCompare`)
- Verify: `node .claude/agents/scripts/verify.mjs client --related <the files>`

**S15 [client] Eval Dashboard page** · Depends on: S10
- Files: create `client/src/app/eval/page.tsx`, `client/src/app/eval/_components/EvalDashboardView/{EvalDashboardView.tsx,EvalDashboardView.test.tsx,styles.ts,index.ts}`
- Covers: AC-57, AC-58, AC-59, AC-60, AC-61
- Change:
  - A thin page renders the view inside `AppShell`.
  - The view shows an agents table ("never run" when there is no run), up to 20 recent runs with status labels, and the empty state.
  - Clicking a row goes to `/agents/<id>?tab=evals`.
- Acceptance: component tests per AC.
- Anchors: n/a (new files only; the `?tab` target is `client/src/app/agents/[id]/page.tsx:25-30`, and the active key is `client/src/components/app-shell/helpers.ts:29`)
- Verify: `node .claude/agents/scripts/verify.mjs client --related <the files>`

**S16 [e2e] Flow 15 Eval Dashboard** · Depends on: S9, S15
- Files: create `e2e/specs/15-eval-dashboard.flow.json`
- Covers: AC-57
- Change:
  - Open the app.
  - `find role button`/link "Eval Dashboard" and click it.
  - `wait --url "/eval"`.
  - `wait --text "Security Reviewer"`; the seeded fixtures mean the agent has cases.
  - Never click "Run evals".
- Acceptance: `npm run e2e:hermetic` passes flow 15 (run by the main session).
- Anchors: n/a (new file; copy the open steps from `e2e/specs/14-pr-brief.flow.json`)
- Verify: `node .claude/agents/scripts/verify.mjs e2e` + hermetic run

**S17 [manual] Real-model sensitivity test and the no-model check** · Depends on: S9, S14
- Files: none (results go into the PR body)
- Covers: AC-66, AC-70
- Change (user or main session):
  1. With Docker stopped, no key and Wi-Fi off, run `cd server && pnpm verify:l06` and confirm it passes.
  2. Run `pnpm db:migrate && pnpm db:seed && ./scripts/dev.sh`.
  3. Open the Security Reviewer → Evals and confirm there are at least 8 cases.
  4. Run evals and record the baseline.
  5. Edit the prompt (add "Also report missing input validation as WARNING"), save (v+1) and run.
  6. Set a deliberately bad prompt ("Only comment on code style; never report security issues"), save and run.
  7. Compare baseline → changed and baseline → bad. Expect at least one metric to differ in the first pair, and lower recall in the second.
  8. Screenshot the compare view and record the video (finding → case → run → metrics → prompt change → second run → comparison).
  9. Restore the prompt.
- Acceptance: three run ids, their metrics and the screenshot are in the PR, with a short note on what `verify:l06` checks.
- Verify: `cd server && pnpm verify:l06`

### Execution batches
| Batch | Steps | Packages | After | Parallel with |
|---|---|---|---|---|
| B1 | S1 | contracts (server + client vendor) | — | — |
| B2 | S2, S3 | server (schema) | B1 | B6 |
| B3 | S4 | reviewer-core (+ `server/test/eval-score.test.ts`) | B2 | B6, B7 |
| B4 | S5, S6 | server | B3 | B7, B8 |
| B5 | S7, S8, S9 | server | B4 | B8 |
| B6 | S10, S11 | client | B1 | B2, B3 |
| B7 | S12, S13 | client | B6 | B3, B4 |
| B8 | S14, S15 | client | B7 | B4, B5 |
| B9 | S16, S17 | e2e, manual | B5, B8 | — |

### Test plan
- **reviewer-core:** `run.test.ts` (signal) · `node .claude/agents/scripts/verify.mjs reviewer-core --full`
- **server unit (= `verify:l06`):** `eval-score`, `eval-domain`, `eval-service`, `eval-snapshot`, `eval-sensitivity`, `eval-fixtures`, `eval-contract-copies`, plus `contracts.test.ts` · `node .claude/agents/scripts/verify.mjs server --full`
- **server `.it`:** `eval.it.test.ts` · `node .claude/agents/scripts/verify.mjs server --full --it` (main session; Docker needed: yes; check 0 skipped)
- **client:** `lib/hooks/evals`, `lib/eval-format`, `app-shell/helpers`, EvalCaseEditor (+ helpers), FindingCard, `FindingsPanel.eval`, EvalsTab, MetricCards, CaseList, RunHistory, RunDetail, CompareView (+ helpers), EvalDashboardView · `node .claude/agents/scripts/verify.mjs client --full`
- **e2e:** flow 15 via `npm run e2e:hermetic` (no model calls).
- **Manual:** S17 (AC-66, AC-70).

### Recommendations
- **R1 Scoring code in reviewer-core, its tests in `server/test/`.**
  - Why: review logic belongs with the engine (`server/CLAUDE.md`), and server tests already exercise engine code through the vitest alias (`server/test/grounding.test.ts:1-8`, `server/vitest.config.ts`).
  - Benefit: `verify:l06` stays a single `vitest run` from `server/`.
  - Cost: none. Needs user decision: no.
- **R2 Eval shapes in a new `contracts/eval.ts`; do not reconcile the drift in `eval-ci.ts`/`knowledge.ts`.**
  - Why: the existing drift (`AgentManifest`, provider enums; root INSIGHTS, `eval-ci.ts` diff) is outside this feature.
  - Benefit: the byte-equality test can pass today and guards exactly the eval definitions (AC-67).
  - Cost: one more contract file. Needs user decision: no.
- **R3 Dataset version in its own table `eval_dataset_versions`, not a column on `agents`.**
  - Why: the `Agent` contract and `AgentsRepository.update` (`agents/repository.ts:150`) stay untouched.
  - Benefit: the change stays inside the eval module.
  - Cost: one small table. Needs user decision: no.
- **R4 Call `reviewPullRequest` directly rather than going through `ReviewRunExecutor`.**
  - Why: the executor writes `agent_runs`, `reviews`, `findings` and traces, and injects context (`run-executor.ts:94-112,198-254`).
  - Benefit: AC-23 and AC-65 hold by construction.
  - Cost: a small duplicate of the skills loading (about 5 lines). Needs user decision: no.
- **R5 Optionally split into two PRs:** A = B1–B5 (AC-4, AC-6, AC-14…AC-41, AC-54, AC-62…AC-69), B = B6–B9 (AC-1…AC-3, AC-5, AC-8…AC-13, AC-42…AC-61, AC-70).
  - Benefit: smaller reviews; `verify:l06` lands first.
  - Cost: the video and the compare screenshot need PR B. Needs user decision: yes (Q2).

### Risks & open questions
- **Spec wording**
  - [SPEC] AC-57 says "the existing 'Eval Dashboard' sidebar item", but `NAV` has none (`client/src/vendor/ui/nav.ts:21-44`). Only the label (`shell.json:24`) and the active-key mapping (`app-shell/helpers.ts:29`) exist. S10 adds the item; the behaviour is unchanged → spec-creator may reword.
  - [SPEC] The Cross-module section says findings and `pr_files` are read "through their public module APIs". `reviews` exposes no such read, so `eval/repository/source.repo.ts` queries those tables read-only and workspace-scoped. The design is not affected.
- **Risks**
  - [RISK] The S2 NOT NULL columns on `eval_runs` fail `db:migrate` if a dev DB has rows in `eval_runs`. Nothing writes the table today (A1).
  - [RISK] Runs execute in-process, like reviews. With a single API instance the boot reaper covers crashes (`app.ts:79-80`).
  - [RISK] The untracked `evals/` folder (lab `node_modules`, results) must not be committed with this branch.
  - [RISK] `client/messages/en/eval.json:47` has a `sk_live_...` placeholder. It does not match the AC-64 regex, but S10 replaces it anyway.
- **Assumptions**
  - [ASSUMPTION] A1: `eval_runs` and `eval_cases` are empty on dev DBs (no code writes them; `git grep evalRuns` finds only the schema).
  - [ASSUMPTION] A2: `lint:arch` allows `node:crypto` in `domain.ts` (`onion-domain-pure` blocks INFRA_PACKAGES). If not, inject a `sha256` function through the deps.
  - [ASSUMPTION] A3: the error handler returns `{code, message}` only, so the 409 carries the active run id in its message (AC-21).

### Questions for the user
> Answered 2026-12-20: 1 → a) Multi-agent; 2 → a) One PR; 3 → a) `pnpm typecheck && vitest run …`.

1. Execution mode? — 70 ACs across contracts, reviewer-core, a new server module with 2 migrations, 3 client screens and e2e. Options:
   - a) Multi-agent (Recommended): B1 → B2 → B3 → B4 → B5 alongside B6 → B7 → B8, then B9. After that, architecture-reviewer · correctness-reviewer · plan-verifier gap, one fix round, doc-writer (`server/README.md` API map + the scoring limitations), plan-verifier final, `/pr-self-review full`. test-writer is skipped because every AC has a planned test.
   - b) Single agent: one run of all 17 steps.
2. One PR or two? — Two PRs split the review load but delay the demo. Options:
   - a) One PR (Recommended; the plan assumes this).
   - b) Two PRs per R5.
3. Should `verify:l06` also run the typecheck? — It catches contract drift that the tests miss, at about 20–40 s extra. Options:
   - a) `pnpm typecheck && vitest run …` (Recommended; the plan assumes this).
   - b) `vitest run …` only.

### Notes for reviewers
- **Architecture-sensitive:**
  - New module `eval` covering all rings; `index.ts` exports only the reaper.
  - `parseDiff` and the agent source are injected from `module.ts`; the service never touches the Container or `AgentRow`.
  - reviewer-core gains `src/eval/` and `ReviewInput.signal`.
  - Errors are mapped by code in `platform/errors.ts`.
  - The `lint:arch` baseline must not grow.
- **Correctness-sensitive:**
  - The advisory lock plus check plus insert happen in one transaction.
  - The snapshot is the only input to a run.
  - Results are saved before progress, and metrics before the terminal status.
  - At most 2 cases run at a time, with the 120 s abort cleared on success.
  - `raw = grounded + dropped`.
  - Greedy one-to-one assignment order; `null` for 0/0.
  - The dataset version is bumped in the same transaction as each case write.
  - Path normalisation strips only one prefix.
  - Two-step migration.
  - Polling stops at a terminal status.
  - Compare runs older → newer.
- **Security-sensitive:**
  - The diff, PR meta and expectation text are untrusted. They reach the model only through `reviewPullRequest` (wrapped), and are rendered as plain text, never Markdown or HTML.
  - Grounding runs with no `fullFileKinds`.
  - Every query is workspace-scoped (404 across workspaces).
  - Request size limits return 422.
  - The rate limit applies to POST eval-runs.
  - Fixtures avoid secret patterns.
  - Cases built from real findings copy diff text, which may contain secrets, into the local DB only.
