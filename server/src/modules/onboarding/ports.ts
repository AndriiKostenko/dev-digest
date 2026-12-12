import type { LLMProvider, OnboardingTour, Provider } from '@devdigest/shared';
import type { IndexCoverageView, RankedFileView } from './domain.js';

/** Application ring: what the onboarding use cases need from the outside, in domain types. */

/** The repository a tour is built for, scoped to the workspace. */
export interface OnboardingRepo {
  id: string;
  fullName: string;
  /** Absolute path of the default-branch clone; null before the first clone. */
  clonePath: string | null;
}

export interface OnboardingRepository {
  /** The repo, scoped to the workspace; null when it is not the caller's. */
  findRepo(workspaceId: string, repoId: string): Promise<OnboardingRepo | null>;
  /** True while a `clone` job for this repo is queued or running. */
  cloneJobActive(workspaceId: string, repoId: string): Promise<boolean>;
  /** The stored tour; null when none is stored or the row is in an old format. */
  getTour(repoId: string): Promise<OnboardingTour | null>;
  /** Replaces the repo's tour (one row per repo). False when the repo no longer exists. */
  saveTour(repoId: string, tour: OnboardingTour): Promise<boolean>;
}

/**
 * The slice of RepoIntel the tour reads (index coverage and rank). `module.ts`
 * passes `container.repoIntel`; onboarding never imports repo-intel.
 */
export interface OnboardingIndexReader {
  getIndexCoverage(repoId: string, opts?: { recount?: boolean }): Promise<IndexCoverageView>;
  getRankedFiles(repoId: string): Promise<RankedFileView[]>;
}

/** Counts prompt tokens (the container's tokenizer satisfies it). */
export interface TokenCounter {
  count(text: string): number;
}

/** The workspace's model for the `onboarding` feature (Settings → Feature Models). */
export type ModelResolver = (workspaceId: string) => Promise<{ provider: Provider; model: string }>;

/** Builds the provider client lazily: API keys are resolved at call time. */
export type LlmFactory = (provider: Provider) => Promise<LLMProvider>;

/** The rendered system prompt (instructions only, no repository data). */
export type SystemPrompt = () => Promise<string>;

/** Structured log sink (Fastify's logger satisfies it). */
export interface Logger {
  info(obj: object, msg: string): void;
  warn(obj: object, msg: string): void;
}
