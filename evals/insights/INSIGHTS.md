# Evals Insights

Non-obvious discoveries from real sessions. Specific and actionable — pass the cold-read test.
See also: `evals/README.md` for the engine, tiers and runners.

---

## What Works

2026-12-20 — The CI evals job needs no LiteLLM proxy when the tool tiers use only `anthropic/*` slugs: the content tier (skills, judge) calls OpenRouter's OpenAI-format API directly, so `deepseek/deepseek-chat` works there, and the Agent SDK tiers (agents, workflow) talk to OpenRouter's Anthropic Skin through `ANTHROPIC_BASE_URL`. The proxy is only needed for non-Anthropic models in the tool tiers. ref: evals/src/runtime/env.ts:50

2026-12-20 — To make a CI job non-blocking, put `continue-on-error: true` on the eval STEP and emit a `::warning::` after it. A job-level `continue-on-error` keeps the run green but still shows that job's check as red on the PR. ref: .github/workflows/evals.yml:209

## What Doesn't Work

2026-12-20 — A `threshold` below 1.0 on a case with few practices hides the loss of a single rule. With the comment-before-expect rule deleted from the unit-testing skill, the `isReviewStale` case still passed 3/4 = 0.75 and the CI gate let the broken skill through. Practices that define the skill need `threshold: 1.0` (or their own case). ref: evals/skills/unit-testing/unit-testing.cases.ts:39

2026-12-20 — An eval cannot catch the removal of a rule the model follows anyway. Deleting "assert on the parsed LLM structure" from the unit-testing skill left the structural-assertions practice at PASS; the benchmark had already flagged it as non_discriminating (100% without the skill too). Check `eval:benchmark` flags before relying on a practice as a regression gate. ref: evals/skills/unit-testing/unit-testing.cases.ts:50

## Codebase Patterns

## Tool & Library Notes

2026-12-20 — `indicative: true` on a workflow `activation` case only downgrades a wrong activation verdict to a warning. If the session errors first (e.g. the SDK throws "Reached maximum number of turns (15)", seen for `engineering-insights activates on a genuine discovery` on claude-haiku-4.5 via OpenRouter), the test still fails. ref: evals/src/dsl/case.ts:144

## Recurring Errors & Fixes

2026-12-20 — In the fork AndriiKostenko/dev-digest, GitHub Actions silently stopped creating runs for `push` and `pull_request` events from 2026-12-10 (PRs #28–#31 had no runs, no banner, billing clean, actionlint clean). `gh run rerun` of an old run still worked. Fix: Settings → Actions → General → Disable actions → Save, then Allow all actions → Save, then push a new commit (a close/reopen of the PR alone did not trigger a run). ref: .github/workflows/evals.yml:54

## Session Notes

2026-12-20 — Lesson 6 lab: extracted the unit-testing skill, evals for it and for test-writer (`// Covers:` rule, delta 0% → 60% → 100%), a dispatch workflow case, and the `evals.yml` CI gate; a deliberately broken skill PR only failed after raising the `isReviewStale` threshold to 1.0. Files: .claude/skills/unit-testing/SKILL.md, evals/skills/unit-testing/unit-testing.cases.ts, evals/agents/test-writer/test-writer.cases.ts, evals/workflow/review-workflow.cases.ts, .github/workflows/evals.yml.

## Open Questions

2026-12-20 — test-writer drops `vi.useRealTimers()` in some runs (v2: 3/5; CI run: FAIL) and writes only `vi.restoreAllMocks()` in `afterEach`. The agent's cleanup rule names "fake timer" but not the call. Would naming `vi.useRealTimers()` explicitly fix it, and should the agent case's threshold also go to 1.0 afterwards? Investigated in: .claude/agents/test-writer.md:55
