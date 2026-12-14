import { z } from 'zod';

/**
 * PR Brief building blocks: Intent, Blast radius, Risks, Smart Diff,
 * and the PR Brief itself (summary, risk areas, review focus).
 */

// ---- Intent ----
/** How sure the classifier (and the server's source checks) are about the derived intent. */
export const IntentConfidence = z.enum(['high', 'medium', 'low']);
export type IntentConfidence = z.infer<typeof IntentConfidence>;

/** Where a piece of intent input came from. Collected by code, never requested by the model. */
export const IntentSourceKind = z.enum(['description', 'linked_issue', 'spec', 'plan', 'files']);
export type IntentSourceKind = z.infer<typeof IntentSourceKind>;

/** Fetch outcome of one source. `unavailable` sources are listed, never invented. */
export const IntentSourceStatus = z.enum(['fetched', 'truncated', 'empty', 'unavailable']);
export type IntentSourceStatus = z.infer<typeof IntentSourceStatus>;

export const IntentSource = z.object({
  kind: IntentSourceKind,
  /** Reference without query string or fragment (e.g. `#12`, `docs/plan.md`, `owner/repo#3`). */
  ref: z.string(),
  status: IntentSourceStatus,
  /** Characters of this source that went into the classifier prompt. */
  chars: z.number().int().min(0).optional(),
  /** Why the source is unavailable/truncated (e.g. "offline", "not a GitHub link"). */
  reason: z.string().optional(),
});
export type IntentSource = z.infer<typeof IntentSource>;

/** A PR's derived intent: what it is meant to change and what it leaves alone. */
export const Intent = z.object({
  summary: z.string(),
  in_scope: z.array(z.string()),
  out_of_scope: z.array(z.string()),
  confidence: IntentConfidence,
  sources: z.array(IntentSource),
  missing_context: z.array(z.string()),
});
export type Intent = z.infer<typeof Intent>;

/**
 * LLM structured output of the intent classifier. Types only: length/count caps
 * are applied in code after parsing (server INSIGHTS). `sources` is not here —
 * the server collects it; the model only reports what context it missed.
 */
export const IntentClassification = z.object({
  summary: z.string(),
  in_scope: z.array(z.string()),
  out_of_scope: z.array(z.string()),
  confidence: IntentConfidence,
  missing_context: z.array(z.string()),
});
export type IntentClassification = z.infer<typeof IntentClassification>;

// ---- Blast radius ----
export const ChangedSymbol = z.object({
  name: z.string(),
  file: z.string(),
  kind: z.string(),
});
export type ChangedSymbol = z.infer<typeof ChangedSymbol>;

export const BlastCaller = z.object({
  name: z.string(),
  file: z.string(),
  line: z.number().int(),
});
export type BlastCaller = z.infer<typeof BlastCaller>;

export const DownstreamImpact = z.object({
  symbol: z.string(),
  callers: z.array(BlastCaller),
  endpoints_affected: z.array(z.string()),
  crons_affected: z.array(z.string()),
});
export type DownstreamImpact = z.infer<typeof DownstreamImpact>;

/** Why a blast radius is incomplete (mirrors the repo-intel facade's degraded reasons). */
export const BlastDegradedReason = z.enum(['flag_off', 'index_failed', 'index_partial', 'repo_too_large', 'no_data']);
export type BlastDegradedReason = z.infer<typeof BlastDegradedReason>;

export const BlastRadius = z.object({
  changed_symbols: z.array(ChangedSymbol),
  downstream: z.array(DownstreamImpact),
  summary: z.string(),
  /** True when the repo index is incomplete; the map may miss callers. */
  degraded: z.boolean(),
  degraded_reason: BlastDegradedReason.nullable(),
});
export type BlastRadius = z.infer<typeof BlastRadius>;

// ---- Risks ----
export const RiskSeverity = z.enum(['high', 'medium', 'low']);
export type RiskSeverity = z.infer<typeof RiskSeverity>;

export const Risk = z.object({
  kind: z.string(),
  title: z.string(),
  explanation: z.string(),
  severity: RiskSeverity,
  file_refs: z.array(z.string()),
});
export type Risk = z.infer<typeof Risk>;

export const Risks = z.object({
  risks: z.array(Risk),
});
export type Risks = z.infer<typeof Risks>;

// ---- Smart Diff ----
export const SmartDiffRole = z.enum(['core', 'tests', 'wiring', 'docs', 'boilerplate']);
export type SmartDiffRole = z.infer<typeof SmartDiffRole>;

export const SmartDiffFile = z.object({
  path: z.string(),
  pseudocode_summary: z.string().nullish(),
  additions: z.number().int(),
  deletions: z.number().int(),
  finding_lines: z.array(z.number().int()),
});
export type SmartDiffFile = z.infer<typeof SmartDiffFile>;

export const SmartDiffGroup = z.object({
  role: SmartDiffRole,
  files: z.array(SmartDiffFile),
});
export type SmartDiffGroup = z.infer<typeof SmartDiffGroup>;

export const ProposedSplit = z.object({
  name: z.string(),
  files: z.array(z.string()),
});
export type ProposedSplit = z.infer<typeof ProposedSplit>;

export const SmartDiff = z.object({
  groups: z.array(SmartDiffGroup),
  split_suggestion: z.object({
    too_big: z.boolean(),
    total_lines: z.number().int(),
    proposed_splits: z.array(ProposedSplit),
  }),
});
export type SmartDiff = z.infer<typeof SmartDiff>;

// ---- PR Brief (pr_brief.json) ----
/** One place a reviewer should look first: a changed file and a new-side line. */
export const ReviewFocusItem = z.object({
  file: z.string(),
  line: z.number().int().min(1),
  reason: z.string(),
});
export type ReviewFocusItem = z.infer<typeof ReviewFocusItem>;

/** A fact source the brief prompt is built from. */
export const BriefInputKind = z.enum(['intent', 'linked_issue', 'blast', 'files', 'smart_diff', 'description', 'specs']);
export type BriefInputKind = z.infer<typeof BriefInputKind>;

/** How much of an input reached the prompt. `missing`/`truncated` inputs are shown as "Built without full data". */
export const BriefInputStatus = z.enum(['used', 'truncated', 'missing', 'empty']);
export type BriefInputStatus = z.infer<typeof BriefInputStatus>;

export const BriefInput = z.object({
  kind: BriefInputKind,
  status: BriefInputStatus,
  /** Why the input is missing or truncated (e.g. "not derived yet"). */
  reason: z.string().optional(),
  /** Tokens of this input that went into the prompt. */
  tokens: z.number().int().optional(),
});
export type BriefInput = z.infer<typeof BriefInput>;

/**
 * LLM structured output of the brief generator. Types only: length/count caps
 * and file/line checks are applied in code after parsing (server INSIGHTS).
 */
export const BriefGeneration = z.object({
  summary: z.string(),
  risks: z.array(Risk),
  /** `line` is any number here: a line of 0, below 1 or non-integer is dropped and counted in code (AC-37, AC-39). */
  review_focus: z.array(z.object({ file: z.string(), line: z.number(), reason: z.string() })),
});
export type BriefGeneration = z.infer<typeof BriefGeneration>;

/** A stored, validated PR brief for one head SHA. */
export const PrBrief = z.object({
  head_sha: z.string(),
  generated_at: z.string(),
  provider: z.string(),
  model: z.string(),
  summary: z.string(),
  risks: z.array(Risk),
  review_focus: z.array(ReviewFocusItem),
  inputs: z.array(BriefInput),
  /** Model items removed by validation (unknown file, line outside the diff). Count-cap cuts are not counted. */
  dropped: z.object({
    risks: z.number().int(),
    review_focus: z.number().int(),
  }),
});
export type PrBrief = z.infer<typeof PrBrief>;

/** `GET`/`POST /pulls/:id/brief` response. `stale` is true when the brief was built for an older head. */
export const PrBriefResponse = z.object({
  brief: PrBrief.nullable(),
  stale: z.boolean(),
  current_head_sha: z.string(),
});
export type PrBriefResponse = z.infer<typeof PrBriefResponse>;
