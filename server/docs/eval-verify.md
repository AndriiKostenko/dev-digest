# Verify the eval pipeline

How-to for checking the eval module without a model or API key. Background: [../../docs/eval-pipeline.md](../../docs/eval-pipeline.md).

## Run the no-model checks

From `server/`:

```bash
pnpm verify:l06
```

The script runs `pnpm typecheck`, then seven test files with Vitest (`server/package.json:15`). None needs a database,
network or key; a scripted fake provider stands in for the model (`server/test/helpers/eval-fakes.ts:379`).

| Test file | Covers |
|---|---|
| `server/test/eval-score.test.ts` | path normalisation, overlap rule, classification, expect-clean cases, invalid citations, determinism, run metrics with `null` for 0/0 (`:61`, `:73`, `:94`, `:211`) |
| `server/test/eval-domain.test.ts` | case drafts from findings, case validation, dataset and config hashes, run status and cost (`:98`, `:193`, `:250`, `:301`) |
| `server/test/eval-service.test.ts` | run start and execution with fakes: concurrency 2, 120 s deadline, error cases, write order, `eval_no_cases`, `eval_run_active`, workspace scoping, drafts (`:51`, `:184`, `:264`) |
| `server/test/eval-snapshot.test.ts` | edits, deletes and creates during a run do not change what it executes or scores (`:32`) |
| `server/test/eval-sensitivity.test.ts` | the sensitivity check below |
| `server/test/eval-fixtures.test.ts` | the seed fixtures: counts per kind, contract-valid, `must_find` inside hunks, no secret patterns (`:28-59`) |
| `server/test/eval-contract-copies.test.ts` | server and client `eval.ts` contracts are identical |

A run of one file: `pnpm exec vitest run test/eval-sensitivity.test.ts`.

An agent can run the same through the shared wrapper from the repo root:
`node .claude/agents/scripts/verify.mjs server --full` (`.claude/agents/scripts/verify.mjs`).

## Run the sensitivity check

The check proves the scorer notices when an agent gets worse. It is the test in
`server/test/eval-sensitivity.test.ts:72-94`. It creates the eight seed fixtures as cases, then runs the real service and
scorer three times, changing only the system prompt of a fake agent:

| Prompt | Fake model answers | Asserted |
|---|---|---|
| baseline (`:24`) | exact findings on every `must_find`, nothing else | recall, precision and citation accuracy are 1; every case passes (`:82-83`) |
| bad (`:26`) | one citation 400-401 on a style nit, far from the diff | recall and passed cases drop; one invalid citation per case (`:85-88`) |
| changed (`:25`) | drops the finding of `ssrf-fetch-of-user-url`, adds one on `pure-refactor` | at least one metric differs; recall drops; `unexpected` is 1 (`:90-93`) |

The fake provider picks its answer from the system prompt text and the fixture's file in the user message
(`server/test/eval-sensitivity.test.ts:43-57`). If a change to the scorer, the fixtures or the engine makes the three
runs score alike, this test fails.

## Run the database-backed check

`server/test/eval.it.test.ts` exercises migrations, the seed, the routes, run start and finish, the boot reaper,
workspace scoping and compare against Postgres. It starts a temporary Postgres through testcontainers and is skipped
without Docker (`server/test/eval.it.test.ts:15`, `:176`, `:240`, `:283`, `:325`). From `server/`:

```bash
pnpm exec vitest run eval.it.test
```

or `node .claude/agents/scripts/verify.mjs server --full --it` from the repo root. The dev database is not touched.

## Try the feature by hand

1. `pnpm db:migrate` then `pnpm db:seed` (`server/package.json:17-18`): the Security Reviewer gets its fixture cases
   (`server/src/db/seed-eval-cases.ts:223`).
2. Open `/eval` for the dashboard, or the agent's Evals tab, and start a run. A run calls the configured model once per
   case, so it needs a provider key and costs tokens. The e2e flow `e2e/specs/15-eval-dashboard.flow.json` only reads the
   dashboard.
