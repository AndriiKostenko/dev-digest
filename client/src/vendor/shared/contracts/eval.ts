import { z } from 'zod';
import { Severity, FindingCategory } from './findings.js';
import { Provider, ReviewStrategy } from './knowledge.js';

/**
 * Eval pipeline contracts (SPEC-05): regression cases for review agents, runs over a
 * frozen snapshot of those cases, code-only scoring, run comparison and the dashboard.
 *
 * This file must stay byte-identical in `server/src/vendor/shared` and
 * `client/src/vendor/shared` (AC-67, checked by `server/test/eval-contract-copies.test.ts`).
 */

// ===========================================================================
// Limits
// ===========================================================================

export const EVAL_DIFF_MAX = 100_000;
export const EVAL_EXPECTATIONS_MAX = 50;
export const EVAL_NAME_MAX = 80;
export const EVAL_META_TITLE_MAX = 300;
export const EVAL_META_BODY_MAX = 20_000;
export const EVAL_CASES_PER_AGENT_MAX = 200;
export const EVAL_RUNS_LIMIT_MAX = 50;

// ===========================================================================
// Cases
// ===========================================================================

export const EvalExpectationKind = z.enum(['must_find', 'must_not_flag']);
export type EvalExpectationKind = z.infer<typeof EvalExpectationKind>;

export const EvalExpectation = z
  .object({
    kind: EvalExpectationKind,
    file: z.string().min(1),
    start_line: z.number().int().min(1),
    end_line: z.number().int().min(1).optional(),
    severity: Severity.optional(),
    category: FindingCategory.optional(),
    title: z.string().optional(),
    note: z.string().optional(),
  })
  .refine((e) => e.end_line === undefined || e.end_line >= e.start_line, {
    message: 'end_line must be greater than or equal to start_line',
    path: ['end_line'],
  });
export type EvalExpectation = z.infer<typeof EvalExpectation>;

export const EvalCaseMeta = z.object({
  pr_title: z.string().max(EVAL_META_TITLE_MAX).optional(),
  pr_body: z.string().max(EVAL_META_BODY_MAX).optional(),
});
export type EvalCaseMeta = z.infer<typeof EvalCaseMeta>;

/** Create/update body for an eval case. */
export const EvalCaseInput = z.object({
  name: z.string().trim().min(1).max(EVAL_NAME_MAX),
  input_diff: z.string().min(1).max(EVAL_DIFF_MAX),
  input_meta: EvalCaseMeta.nullish(),
  expectations: z.array(EvalExpectation).max(EVAL_EXPECTATIONS_MAX),
  notes: z.string().nullish(),
  source_finding_id: z.string().nullish(),
});
export type EvalCaseInput = z.infer<typeof EvalCaseInput>;

export const EvalCaseSource = z.enum(['finding', 'manual', 'fixture']);
export type EvalCaseSource = z.infer<typeof EvalCaseSource>;

export const EvalCase = EvalCaseInput.extend({
  id: z.string(),
  agent_id: z.string(),
  source: EvalCaseSource,
  created_at: z.string(),
  updated_at: z.string(),
});
export type EvalCase = z.infer<typeof EvalCase>;

export const EvalDraftWarning = z.enum(['range_outside_diff']);
export type EvalDraftWarning = z.infer<typeof EvalDraftWarning>;

/** Prefilled case built from a judged finding; nothing is persisted. */
export const EvalCaseDraft = z.object({
  agent_id: z.string(),
  agent_name: z.string(),
  case: EvalCaseInput,
  requires_confirmation: z.boolean(),
  warnings: z.array(EvalDraftWarning),
  existing_case_id: z.string().nullable(),
});
export type EvalCaseDraft = z.infer<typeof EvalCaseDraft>;

// ===========================================================================
// Runs
// ===========================================================================

export const EvalRunStatus = z.enum(['running', 'completed', 'partial', 'failed']);
export type EvalRunStatus = z.infer<typeof EvalRunStatus>;

export const EvalRunSkill = z.object({
  id: z.string(),
  name: z.string(),
  version: z.number().int(),
  body_sha256: z.string(),
});
export type EvalRunSkill = z.infer<typeof EvalRunSkill>;

/** Agent config captured when the run starts. */
export const EvalRunConfig = z.object({
  agent_id: z.string(),
  agent_name: z.string(),
  agent_version: z.number().int(),
  provider: Provider,
  model: z.string(),
  system_prompt: z.string(),
  prompt_sha256: z.string(),
  strategy: ReviewStrategy,
  skills: z.array(EvalRunSkill),
});
export type EvalRunConfig = z.infer<typeof EvalRunConfig>;

const Ratio = z.number().min(0).max(1).nullable();
const Count = z.number().int().min(0);

export const EvalRunMetrics = z.object({
  recall: Ratio,
  precision: Ratio,
  citation_accuracy: Ratio,
  invalid_citations: Count,
  cases_total: Count,
  cases_scored: Count,
  cases_passed: Count,
  cases_errored: Count,
  must_find_total: Count,
  must_find_matched: Count,
  true_positives: Count,
  must_not_flag_hits: Count,
  duplicates: Count,
  unexpected: Count,
});
export type EvalRunMetrics = z.infer<typeof EvalRunMetrics>;

export const EvalRunSummary = z.object({
  id: z.string(),
  agent_id: z.string(),
  agent_name: z.string(),
  status: EvalRunStatus,
  started_at: z.string(),
  finished_at: z.string().nullable(),
  agent_version: z.number().int(),
  model: z.string(),
  provider: Provider,
  prompt_sha256: z.string(),
  dataset_version: z.number().int(),
  dataset_hash: z.string(),
  progress: z.object({ done: Count, total: Count }),
  metrics: EvalRunMetrics.nullable(),
  cost_usd: z.number().nullable(),
  cost_complete: z.boolean(),
  duration_ms: z.number().int().nullable(),
  error: z.string().nullable(),
});
export type EvalRunSummary = z.infer<typeof EvalRunSummary>;

export const EvalFindingClass = z.enum([
  'true_positive',
  'must_not_flag_hit',
  'duplicate',
  'unexpected',
]);
export type EvalFindingClass = z.infer<typeof EvalFindingClass>;

export const EvalExpectationOutcome = z.enum(['matched', 'missed', 'violated', 'clear']);
export type EvalExpectationOutcome = z.infer<typeof EvalExpectationOutcome>;

export const EvalCaseResultStatus = z.enum(['scored', 'error']);
export type EvalCaseResultStatus = z.infer<typeof EvalCaseResultStatus>;

export const EvalClassifiedFinding = z.object({
  file: z.string(),
  start_line: z.number().int(),
  end_line: z.number().int(),
  severity: Severity,
  category: FindingCategory,
  title: z.string(),
  class: EvalFindingClass,
});
export type EvalClassifiedFinding = z.infer<typeof EvalClassifiedFinding>;

export const EvalDroppedCitation = z.object({
  file: z.string(),
  start_line: z.number().int(),
  end_line: z.number().int(),
  title: z.string(),
  reason: z.string(),
});
export type EvalDroppedCitation = z.infer<typeof EvalDroppedCitation>;

/** One snapshot case of a run. `case_id` is null once the source case was deleted. */
export const EvalCaseResult = z.object({
  case_id: z.string().nullable(),
  case_name: z.string(),
  status: EvalCaseResultStatus,
  pass: z.boolean().nullable(),
  expectations: z.array(
    z.object({
      expectation: EvalExpectation,
      outcome: EvalExpectationOutcome,
    }),
  ),
  findings: z.array(EvalClassifiedFinding),
  dropped: z.array(EvalDroppedCitation),
  recall: Ratio,
  precision: Ratio,
  invalid_citations: Count,
  cost_usd: z.number().nullable(),
  duration_ms: z.number().int().nullable(),
  error: z.string().nullable(),
});
export type EvalCaseResult = z.infer<typeof EvalCaseResult>;

export const EvalRunDetail = EvalRunSummary.extend({
  config: EvalRunConfig,
  results: z.array(EvalCaseResult),
});
export type EvalRunDetail = z.infer<typeof EvalRunDetail>;

// ===========================================================================
// Compare + dashboard
// ===========================================================================

const SkillRef = z.object({ id: z.string(), name: z.string() });

export const EvalRunComparison = z.object({
  base: EvalRunSummary,
  head: EvalRunSummary,
  same_dataset: z.boolean(),
  deltas: z.object({
    recall: z.number().nullable(),
    precision: z.number().nullable(),
    citation_accuracy: z.number().nullable(),
    cost_usd: z.number().nullable(),
    cases_passed: z.number().int(),
  }),
  config_diff: z.object({
    provider_changed: z.boolean(),
    model_changed: z.boolean(),
    strategy_changed: z.boolean(),
    prompt: z.object({ base: z.string(), head: z.string() }).nullable(),
    skills: z.object({
      added: z.array(SkillRef),
      removed: z.array(SkillRef),
      version_changed: z.array(SkillRef),
    }),
  }),
  case_changes: z.array(
    z.object({
      case_id: z.string(),
      name: z.string(),
      base_pass: z.boolean(),
      head_pass: z.boolean(),
    }),
  ),
});
export type EvalRunComparison = z.infer<typeof EvalRunComparison>;

export const EvalDashboard = z.object({
  agents: z.array(
    z.object({
      agent_id: z.string(),
      name: z.string(),
      model: z.string(),
      enabled: z.boolean(),
      cases_total: Count,
      last_run: EvalRunSummary.nullable(),
    }),
  ),
  recent_runs: z.array(EvalRunSummary).max(20),
});
export type EvalDashboard = z.infer<typeof EvalDashboard>;

// ===========================================================================
// Request schemas
// ===========================================================================

/** `GET /agents/:id/eval-runs?limit=` */
export const EvalRunsQuery = z.object({
  limit: z.coerce.number().int().min(1).max(EVAL_RUNS_LIMIT_MAX).optional(),
});
export type EvalRunsQuery = z.infer<typeof EvalRunsQuery>;

/** `GET /eval-runs/compare?base=&head=` */
export const EvalCompareQuery = z.object({
  base: z.string().uuid(),
  head: z.string().uuid(),
});
export type EvalCompareQuery = z.infer<typeof EvalCompareQuery>;
