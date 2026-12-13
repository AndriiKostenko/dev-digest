/* hooks/brief.ts — React Query hooks for the PR brief (SPEC-04): the stored brief of a PR
   and the synchronous generate / regenerate call. Not re-exported from the hooks barrel:
   import from "@/lib/hooks/brief". */
"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { PrBriefResponse } from "@devdigest/shared";
import { api } from "../api";

/** One factory for the brief domain: generic → specific, so a prefix invalidates a branch. */
export const briefKeys = {
  all: ["brief"] as const,
  pr: (prId: string) => [...briefKeys.all, "pr", prId] as const,
};

/** Stored brief of a PR (or `brief: null`), plus whether it is stale against the PR's current head. */
export function usePrBrief(prId: string | null | undefined) {
  return useQuery({
    queryKey: briefKeys.pr(prId ?? ""),
    queryFn: () => api.get<PrBriefResponse>(`/pulls/${prId}/brief`),
    enabled: !!prId,
  });
}

/**
 * Generate (or regenerate) the PR brief: one model call on the server, synchronous. The response
 * replaces the cached brief. No `onError`: the global MutationCache shows the error toast and the
 * cache keeps the previous brief (AC-11).
 */
export function useGenerateBrief(prId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api.post<PrBriefResponse>(`/pulls/${prId}/brief`),
    onSuccess: (data) => {
      qc.setQueryData<PrBriefResponse>(briefKeys.pr(prId), data);
    },
  });
}
