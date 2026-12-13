import type { BlastRadius, LLMProvider, PrBrief, PrIntentResponse, Provider, SmartDiff } from '@devdigest/shared';
import type { BriefChangedFile } from './domain.js';

/** Application ring: what the brief use cases need from the outside, in domain types. */

/** The PR a brief is built for, scoped to the workspace. */
export interface BriefPull {
  id: string;
  repoId: string;
  title: string;
  body: string | null;
  headSha: string;
  /** Default-branch clone of the PR's repo; null before the first clone. */
  clonePath: string | null;
}

export interface BriefRepository {
  /** The PR, scoped to the workspace; null when it is not the caller's. */
  findPull(workspaceId: string, prId: string): Promise<BriefPull | null>;
  /** Stored `pr_files` rows of the PR (synced by `GET /pulls/:id`). */
  listFiles(prId: string): Promise<BriefChangedFile[]>;
  /** The stored brief; null when none is stored or it does not parse (AC-29). */
  getBrief(prId: string): Promise<PrBrief | null>;
  /** Replaces the PR's brief (one row per PR). False when the PR no longer exists. */
  saveBrief(prId: string, brief: PrBrief): Promise<boolean>;
}

/** Stored intent only; never derives (AC-34). The intent module's `intentForBrief` satisfies it. */
export interface BriefIntentReader {
  get(workspaceId: string, prId: string): Promise<PrIntentResponse>;
}

/** The blast module's service satisfies it. */
export interface BriefBlastReader {
  get(workspaceId: string, prId: string): Promise<BlastRadius>;
}

/** The smart-diff module's service satisfies it. */
export interface BriefSmartDiffReader {
  get(workspaceId: string, prId: string): Promise<SmartDiff>;
}

/** Spec documents attached to enabled agents (project-context `forBrief`). */
export interface BriefSpecsReader {
  forBrief(
    workspaceId: string,
    clonePath: string | null,
  ): Promise<{ docs: { path: string; text: string }[]; missingReason: string | null }>;
}

/** Counts prompt tokens (the container's tokenizer satisfies it). */
export interface TokenCounter {
  count(text: string): number;
}

/** The workspace's model for the `risk_brief` feature (Settings → Feature Models). */
export type ModelResolver = (workspaceId: string) => Promise<{ provider: Provider; model: string }>;

/** Builds the provider client lazily: API keys are resolved at call time. */
export type LlmFactory = (provider: Provider) => Promise<LLMProvider>;

/** Structured log sink (Fastify's logger satisfies it). */
export interface Logger {
  info(obj: object, msg: string): void;
  warn(obj: object, msg: string): void;
}
