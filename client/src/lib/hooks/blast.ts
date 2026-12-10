/* hooks/blast.ts — React Query hook for the M4 Blast Radius: the PR's changed symbols,
   their callers and the endpoints/crons behind them, read from the repo index. Not
   re-exported from the hooks barrel: import from "@/lib/hooks/blast". */
"use client";

import { useQuery } from "@tanstack/react-query";
import type { BlastResponse } from "@devdigest/shared";
import { api } from "../api";

/** One factory for the blast domain: generic → specific, so a prefix invalidates a branch. */
export const blastKeys = {
  all: ["blast"] as const,
  pr: (prId: string) => [...blastKeys.all, "pr", prId] as const,
};

/** What else the PR's changes can affect: changed symbols, callers, endpoints and crons. */
export function useBlastRadius(prId: string | null | undefined) {
  return useQuery({
    queryKey: blastKeys.pr(prId ?? ""),
    queryFn: () => api.get<BlastResponse>(`/pulls/${prId}/blast`),
    enabled: !!prId,
  });
}
