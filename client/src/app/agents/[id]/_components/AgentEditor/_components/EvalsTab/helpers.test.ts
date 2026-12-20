import { describe, it, expect } from "vitest";
import type { EvalCaseResult, EvalRunDetail, EvalRunSummary } from "@devdigest/shared";
import {
  HISTORY_LIMIT,
  caseOutcome,
  delta,
  expectationCounts,
  historyRows,
  latestFinished,
  selectableRun,
} from "./helpers";

function run(id: string, status: EvalRunSummary["status"]): EvalRunSummary {
  return {
    id,
    agent_id: "a1",
    agent_name: "Security Reviewer",
    status,
    started_at: "2026-12-20T10:00:00.000Z",
    finished_at: null,
    agent_version: 1,
    model: "gpt-4.1",
    provider: "openai",
    prompt_sha256: "abcdef0123456789",
    dataset_version: 1,
    dataset_hash: "h",
    progress: { done: 0, total: 1 },
    metrics: null,
    cost_usd: null,
    cost_complete: true,
    duration_ms: null,
    error: null,
  };
}

function result(o: Partial<EvalCaseResult>): EvalCaseResult {
  return {
    case_id: "c1",
    case_name: "case",
    status: "scored",
    pass: true,
    expectations: [],
    findings: [],
    dropped: [],
    recall: null,
    precision: null,
    invalid_citations: 0,
    cost_usd: null,
    duration_ms: null,
    error: null,
    ...o,
  };
}

function detail(results: EvalCaseResult[]): EvalRunDetail {
  return {
    ...run("r1", "completed"),
    config: {
      agent_id: "a1",
      agent_name: "Security Reviewer",
      agent_version: 1,
      provider: "openai",
      model: "gpt-4.1",
      system_prompt: "p",
      prompt_sha256: "abc",
      strategy: "single-pass",
      skills: [],
    },
    results,
  };
}

describe("EvalsTab helpers", () => {
  it("selects only completed or partial runs, and picks the latest two of them", () => {
    expect(["running", "completed", "partial", "failed"].map((s) => selectableRun({ status: s as never }))).toEqual([
      false,
      true,
      true,
      false,
    ]);
    const runs = [run("r4", "running"), run("r3", "failed"), run("r2", "partial"), run("r1", "completed")];
    const { latest, previous } = latestFinished(runs);
    expect([latest?.id, previous?.id]).toEqual(["r2", "r1"]);
    expect(latestFinished([run("x", "failed")])).toEqual({ latest: null, previous: null });
  });

  it("computes deltas only when both sides are known", () => {
    expect(delta(0.8, 0.75)).toBeCloseTo(0.05);
    expect(delta(null, 0.5)).toBeNull();
    expect(delta(0.5, undefined)).toBeNull();
  });

  it("counts expectations per kind", () => {
    expect(
      expectationCounts([
        { kind: "must_find", file: "a", start_line: 1 },
        { kind: "must_not_flag", file: "a", start_line: 5 },
        { kind: "must_find", file: "b", start_line: 2 },
      ]),
    ).toEqual({ mustFind: 2, mustNotFlag: 1 });
    expect(expectationCounts([])).toEqual({ mustFind: 0, mustNotFlag: 0 });
  });

  it("derives a case outcome from the latest finished run", () => {
    expect(caseOutcome({ id: "c1" }, null)).toEqual({ kind: "never_run" });
    expect(caseOutcome({ id: "c2" }, detail([result({})]))).toEqual({ kind: "not_in_last_run" });
    expect(caseOutcome({ id: "c1" }, detail([result({ status: "error", pass: null })]))).toEqual({ kind: "error" });
    expect(caseOutcome({ id: "c1" }, detail([result({})]))).toEqual({ kind: "passed" });
    const failed = result({
      pass: false,
      expectations: [
        { expectation: { kind: "must_find", file: "a", start_line: 1 }, outcome: "missed" },
        { expectation: { kind: "must_not_flag", file: "a", start_line: 9 }, outcome: "clear" },
      ],
    });
    expect(caseOutcome({ id: "c1" }, detail([failed]))).toEqual({ kind: "failed", expected: 1, got: 0 });
  });

  it("puts a running run on top and caps the history", () => {
    const runs = [run("r2", "completed"), run("r3", "running"), run("r1", "failed")];
    expect(historyRows(runs).map((r) => r.id)).toEqual(["r3", "r2", "r1"]);
    const many = Array.from({ length: HISTORY_LIMIT + 5 }, (_, i) => run(`r${i}`, "completed"));
    expect(historyRows(many)).toHaveLength(HISTORY_LIMIT);
  });
});
