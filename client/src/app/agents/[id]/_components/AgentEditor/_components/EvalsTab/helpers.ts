/* Pure helpers for the agent's Evals tab (SPEC-05): which run the metric cards show, each case's
   outcome in the latest finished run, and which history rows can be selected for Compare. */
import type { EvalCase, EvalExpectation, EvalRunDetail, EvalRunSummary } from "@devdigest/shared";

/** At most this many history rows are shown (AC-46; the server caps the list at the same value). */
export const HISTORY_LIMIT = 50;

/** A run whose metrics are usable: `completed` or `partial` (AC-43, AC-48). */
export function selectableRun(run: Pick<EvalRunSummary, "status">): boolean {
  return run.status === "completed" || run.status === "partial";
}

/** The newest finished run and the finished run before it, from a newest-first list. */
export function latestFinished(runs: readonly EvalRunSummary[]): {
  latest: EvalRunSummary | null;
  previous: EvalRunSummary | null;
} {
  const finished = runs.filter(selectableRun);
  return { latest: finished[0] ?? null, previous: finished[1] ?? null };
}

/** `a − b`, or `null` when either side is unknown (a 0/0 ratio is never compared, AC-38). */
export function delta(a: number | null | undefined, b: number | null | undefined): number | null {
  return a == null || b == null ? null : a - b;
}

export interface ExpectationCounts {
  mustFind: number;
  mustNotFlag: number;
}

/** Counts per kind; both zero means an expect-clean case (AC-44). */
export function expectationCounts(expectations: readonly EvalExpectation[]): ExpectationCounts {
  let mustFind = 0;
  let mustNotFlag = 0;
  for (const e of expectations) {
    if (e.kind === "must_find") mustFind += 1;
    else mustNotFlag += 1;
  }
  return { mustFind, mustNotFlag };
}

export type CaseOutcome =
  | { kind: "never_run" }
  | { kind: "not_in_last_run" }
  | { kind: "error" }
  | { kind: "passed" }
  | { kind: "failed"; expected: number; got: number };

/**
 * A case's outcome in the latest finished run (AC-44). `detail` is that run's detail, or `null`
 * when the agent has no finished run. "expected X, got Y" = must_find expectations vs grounded
 * findings the agent reported on the case.
 */
export function caseOutcome(evalCase: Pick<EvalCase, "id">, detail: EvalRunDetail | null): CaseOutcome {
  if (!detail) return { kind: "never_run" };
  const result = detail.results.find((r) => r.case_id === evalCase.id);
  if (!result) return { kind: "not_in_last_run" };
  if (result.status === "error") return { kind: "error" };
  if (result.pass) return { kind: "passed" };
  const expected = result.expectations.filter((e) => e.expectation.kind === "must_find").length;
  return { kind: "failed", expected, got: result.findings.length };
}

/** Newest first, a running run on top, at most `HISTORY_LIMIT` rows (AC-42, AC-46). */
export function historyRows(runs: readonly EvalRunSummary[]): EvalRunSummary[] {
  const running = runs.filter((r) => r.status === "running");
  const rest = runs.filter((r) => r.status !== "running");
  return [...running, ...rest].slice(0, HISTORY_LIMIT);
}
