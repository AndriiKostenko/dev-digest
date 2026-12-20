/* hooks/evals.ts — React Query hooks for the eval pipeline (SPEC-05): an agent's eval cases,
   the draft built from a judged finding, eval runs (polled while running), run comparison and
   the Eval Dashboard. Not re-exported from the hooks barrel: import from "@/lib/hooks/evals". */
"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type {
  EvalCase,
  EvalCaseDraft,
  EvalCaseInput,
  EvalDashboard,
  EvalRunComparison,
  EvalRunDetail,
  EvalRunSummary,
} from "@devdigest/shared";
import { api } from "../api";

/** How often a running eval run (history list or detail) is re-fetched (AC-42). */
export const EVAL_RUN_POLL_MS = 2_000;

/** One factory for the eval domain: generic → specific, so a prefix invalidates a branch. */
export const evalKeys = {
  all: ["evals"] as const,
  agent: (agentId: string) => [...evalKeys.all, "agent", agentId] as const,
  cases: (agentId: string) => [...evalKeys.agent(agentId), "cases"] as const,
  runs: (agentId: string) => [...evalKeys.agent(agentId), "runs"] as const,
  run: (runId: string) => [...evalKeys.all, "run", runId] as const,
  compare: (base: string, head: string) => [...evalKeys.all, "compare", base, head] as const,
  dashboard: () => [...evalKeys.all, "dashboard"] as const,
};

const isRunning = (run: Pick<EvalRunSummary, "status"> | undefined) => run?.status === "running";

/** Saves of one agent's cases share a mutation scope, so they reach the server in order. */
const caseScope = (agentId: string) => ({ id: evalKeys.cases(agentId).join("/") });

// ---------------------------------------------------------------------------
// Cases
// ---------------------------------------------------------------------------

export function useEvalCases(agentId: string | null | undefined) {
  return useQuery({
    queryKey: evalKeys.cases(agentId ?? ""),
    queryFn: () => api.get<EvalCase[]>(`/agents/${agentId}/eval-cases`),
    enabled: !!agentId,
  });
}

function useInvalidateCases(agentId: string) {
  const qc = useQueryClient();
  return () =>
    Promise.all([
      qc.invalidateQueries({ queryKey: evalKeys.cases(agentId) }),
      qc.invalidateQueries({ queryKey: evalKeys.dashboard() }),
    ]);
}

/** Create a case (`POST /agents/:id/eval-cases`). Errors are toasted by the global MutationCache. */
export function useCreateEvalCase(agentId: string) {
  const invalidate = useInvalidateCases(agentId);
  return useMutation({
    scope: caseScope(agentId),
    mutationFn: (input: EvalCaseInput) => api.post<EvalCase>(`/agents/${agentId}/eval-cases`, input),
    onSuccess: invalidate,
  });
}

/** Update a case (`PUT /eval-cases/:id`). */
export function useUpdateEvalCase(agentId: string) {
  const invalidate = useInvalidateCases(agentId);
  return useMutation({
    scope: caseScope(agentId),
    mutationFn: ({ id, input }: { id: string; input: EvalCaseInput }) =>
      api.put<EvalCase>(`/eval-cases/${id}`, input),
    onSuccess: invalidate,
  });
}

/** Delete a case (`DELETE /eval-cases/:id`, 204). Past runs keep their snapshot (AC-16). */
export function useDeleteEvalCase(agentId: string) {
  const invalidate = useInvalidateCases(agentId);
  return useMutation({
    scope: caseScope(agentId),
    mutationFn: (caseId: string) => api.del<void>(`/eval-cases/${caseId}`),
    onSuccess: invalidate,
  });
}

/**
 * Build a case draft from a judged finding (`POST /findings/:id/eval-case-draft`). The server
 * persists nothing (AC-3); a 422 (no agent, no stored patch) is toasted by the MutationCache (AC-7).
 */
export function useEvalCaseDraft() {
  return useMutation({
    mutationFn: (findingId: string) => api.post<EvalCaseDraft>(`/findings/${findingId}/eval-case-draft`),
  });
}

// ---------------------------------------------------------------------------
// Runs
// ---------------------------------------------------------------------------

/** Start a run (`POST /agents/:id/eval-runs`, 202). The new `running` run goes on top of the history. */
export function useStartEvalRun(agentId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api.post<EvalRunSummary>(`/agents/${agentId}/eval-runs`),
    onSuccess: (run) => {
      qc.setQueryData<EvalRunSummary[]>(evalKeys.runs(agentId), (prev) =>
        prev ? [run, ...prev.filter((r) => r.id !== run.id)] : [run],
      );
      void qc.invalidateQueries({ queryKey: evalKeys.runs(agentId) });
      void qc.invalidateQueries({ queryKey: evalKeys.dashboard() });
    },
  });
}

/** Run history, newest first; re-fetched every 2 s while any run is `running` (AC-42). */
export function useEvalRuns(agentId: string | null | undefined) {
  return useQuery({
    queryKey: evalKeys.runs(agentId ?? ""),
    queryFn: () => api.get<EvalRunSummary[]>(`/agents/${agentId}/eval-runs`),
    enabled: !!agentId,
    refetchInterval: (query) => (query.state.data?.some(isRunning) ? EVAL_RUN_POLL_MS : false),
  });
}

/** One run with its config and case results; re-fetched every 2 s while it is `running`. */
export function useEvalRun(runId: string | null | undefined) {
  return useQuery({
    queryKey: evalKeys.run(runId ?? ""),
    queryFn: () => api.get<EvalRunDetail>(`/eval-runs/${runId}`),
    enabled: !!runId,
    refetchInterval: (query) => (isRunning(query.state.data) ? EVAL_RUN_POLL_MS : false),
  });
}

/** Compare two finished runs of one agent; the server orders them older → newer (AC-49). */
export function useEvalCompare(base: string | null | undefined, head: string | null | undefined) {
  return useQuery({
    queryKey: evalKeys.compare(base ?? "", head ?? ""),
    queryFn: () =>
      api.get<EvalRunComparison>(
        `/eval-runs/compare?base=${encodeURIComponent(base ?? "")}&head=${encodeURIComponent(head ?? "")}`,
      ),
    enabled: !!base && !!head,
  });
}

/** Agents with cases plus the 20 most recent runs across agents (AC-58, AC-59). */
export function useEvalDashboard() {
  return useQuery({
    queryKey: evalKeys.dashboard(),
    queryFn: () => api.get<EvalDashboard>(`/evals/dashboard`),
  });
}
