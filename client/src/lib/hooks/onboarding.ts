/* hooks/onboarding.ts — React Query hooks for the repository Onboarding Tour (SPEC-03): read the
   tour state, generate (or regenerate) the tour, and resync a repository whose clone is missing. */
"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { OnboardingState } from "@devdigest/shared";
import { api } from "../api";
import { useRefreshRepo } from "./core";

/** How often the tour state is re-fetched while the repository's clone is in progress (AC-44). */
export const ONBOARDING_CLONE_POLL_MS = 5_000;

/** One factory for the onboarding domain: generic → specific, so a prefix invalidates a branch. */
export const onboardingKeys = {
  all: ["onboarding"] as const,
  repo: (repoId: string) => [...onboardingKeys.all, "repo", repoId] as const,
  state: (repoId: string) => [...onboardingKeys.repo(repoId), "state"] as const,
  generate: (repoId: string) => [...onboardingKeys.repo(repoId), "generate"] as const,
};

/** Clone state, stored tour (or live skeleton) and the index's current commit. No LLM call. */
export function useOnboarding(repoId: string | null | undefined) {
  return useQuery({
    queryKey: onboardingKeys.state(repoId ?? ""),
    queryFn: () => api.get<OnboardingState>(`/repos/${repoId}/onboarding`),
    enabled: !!repoId,
    refetchInterval: (query) =>
      query.state.data?.clone === "cloning" ? ONBOARDING_CLONE_POLL_MS : false,
  });
}

/**
 * Generates the tour with one LLM call. On success the response replaces the cached state.
 * On failure the error is an `ApiError`; for a model failure its `details.tour` carries the
 * deterministic skeleton with status `unavailable` (AC-24). The global `MutationCache` toasts it.
 */
export function useGenerateOnboarding(repoId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationKey: onboardingKeys.generate(repoId),
    mutationFn: () => api.post<OnboardingState>(`/repos/${repoId}/onboarding/generate`),
    onSuccess: (state) => qc.setQueryData(onboardingKeys.state(repoId), state),
  });
}

/**
 * "Resync" on the "Clone missing" card: enqueues a clone via `POST /repos/:id/refresh` (AC-41),
 * then re-reads the tour state, which reports `cloning` while the job runs and so starts polling.
 * Wraps `useRefreshRepo` rather than nesting a second mutation, so a failure toasts once.
 */
export function useResyncOnboarding(repoId: string) {
  const qc = useQueryClient();
  const refresh = useRefreshRepo();
  const resync = () =>
    refresh.mutate(repoId, {
      onSuccess: () => qc.invalidateQueries({ queryKey: onboardingKeys.repo(repoId) }),
    });
  return { resync, isPending: refresh.isPending };
}
