/* Test-only builders and render wrapper for the Evals tab and its sub-components. */
import React from "react";
import { render, type RenderResult } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { EvalCase, EvalCaseResult, EvalRunDetail, EvalRunMetrics, EvalRunSummary } from "@devdigest/shared";
import evalMessages from "../../../../../../../../messages/en/eval.json";
import agentsMessages from "../../../../../../../../messages/en/agents.json";

export function metrics(o: Partial<EvalRunMetrics> = {}): EvalRunMetrics {
  return {
    recall: 0.8,
    precision: 0.9,
    citation_accuracy: 0.95,
    invalid_citations: 1,
    cases_total: 20,
    cases_scored: 20,
    cases_passed: 17,
    cases_errored: 0,
    must_find_total: 10,
    must_find_matched: 8,
    true_positives: 8,
    must_not_flag_hits: 0,
    duplicates: 0,
    unexpected: 1,
    ...o,
  };
}

export function runSummary(o: Partial<EvalRunSummary> & Pick<EvalRunSummary, "id">): EvalRunSummary {
  return {
    agent_id: "a1",
    agent_name: "Security Reviewer",
    status: "completed",
    started_at: "2026-12-20T10:00:00.000Z",
    finished_at: "2026-12-20T10:01:00.000Z",
    agent_version: 7,
    model: "gpt-4.1",
    provider: "openai",
    prompt_sha256: "0123456789abcdef0123",
    dataset_version: 3,
    dataset_hash: "dataset-hash",
    progress: { done: 20, total: 20 },
    metrics: metrics(),
    cost_usd: 0.23,
    cost_complete: true,
    duration_ms: 60_000,
    error: null,
    ...o,
  };
}

export function caseResult(o: Partial<EvalCaseResult> = {}): EvalCaseResult {
  return {
    case_id: "c1",
    case_name: "sql-concat",
    status: "scored",
    pass: true,
    expectations: [],
    findings: [],
    dropped: [],
    recall: null,
    precision: null,
    invalid_citations: 0,
    cost_usd: 0.01,
    duration_ms: 1000,
    error: null,
    ...o,
  };
}

export function runDetail(o: Partial<EvalRunDetail> & Pick<EvalRunDetail, "id">): EvalRunDetail {
  return {
    ...runSummary(o),
    config: {
      agent_id: "a1",
      agent_name: "Security Reviewer",
      agent_version: 7,
      provider: "openai",
      model: "gpt-4.1",
      system_prompt: "Review for security issues.",
      prompt_sha256: "0123456789abcdef0123",
      strategy: "single-pass",
      skills: [],
    },
    results: [],
    ...o,
  };
}

export function evalCase(o: Partial<EvalCase> & Pick<EvalCase, "id" | "name">): EvalCase {
  return {
    agent_id: "a1",
    input_diff: "diff --git a/src/db.ts b/src/db.ts\n--- a/src/db.ts\n+++ b/src/db.ts\n@@ -1,2 +1,3 @@\n a\n+query(id)\n c",
    input_meta: null,
    expectations: [{ kind: "must_find", file: "src/db.ts", start_line: 2 }],
    notes: null,
    source_finding_id: null,
    source: "manual",
    created_at: "2026-12-20T09:00:00.000Z",
    updated_at: "2026-12-20T09:00:00.000Z",
    ...o,
  };
}

export const MESSAGES = { eval: evalMessages, agents: agentsMessages };

export function renderWithIntl(ui: React.ReactElement): RenderResult {
  return render(
    <NextIntlClientProvider locale="en" timeZone="UTC" messages={MESSAGES}>
      {ui}
    </NextIntlClientProvider>,
  );
}
