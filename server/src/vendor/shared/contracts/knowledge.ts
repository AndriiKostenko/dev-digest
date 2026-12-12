import { z } from 'zod';

/**
 * Conformance, Onboarding, Eval, Memory, Conventions, Skills,
 * Agents and their DTOs.
 */

// ---- Conformance ----
export const ConformanceStatus = z.enum(['implemented', 'missing', 'out_of_scope']);
export type ConformanceStatus = z.infer<typeof ConformanceStatus>;

export const ConformanceItem = z.object({
  requirement: z.string(),
  status: ConformanceStatus,
  evidence_file: z.string().nullish(),
  notes: z.string().nullish(),
});
export type ConformanceItem = z.infer<typeof ConformanceItem>;

export const Conformance = z.object({
  spec_id: z.string(),
  spec_title: z.string(),
  items: z.array(ConformanceItem),
  completeness_pct: z.number().min(0).max(100),
});
export type Conformance = z.infer<typeof Conformance>;

// ---- Onboarding (repository tour, SPEC-03) ----
// Deterministic facts (paths, importers, run commands) come from the index and
// the clone root; the LLM only adds prose, reasons, notes and first tasks.
// Length limits on LLM-written fields are applied in code (grounding), not here.

export const OnboardingTourStatus = z.enum(['complete', 'partial', 'skeleton', 'unavailable']);
export type OnboardingTourStatus = z.infer<typeof OnboardingTourStatus>;

export const OnboardingReason = z.enum([
  'index_not_full',
  'bounded',
  'no_supported_files',
  'index_disabled',
  'not_indexed',
]);
export type OnboardingReason = z.infer<typeof OnboardingReason>;

// "Indexed X of Y JS/TS source files". Y and `bounded` are null when unknown.
// `index_status` is null when the repo has never been indexed or the index is off.
export const OnboardingCoverage = z.object({
  indexed_files: z.number().int().nonnegative(),
  js_ts_files: z.number().int().nonnegative().nullable(),
  bounded: z.number().int().nonnegative().nullable(),
  index_status: z.enum(['full', 'partial', 'degraded', 'failed']).nullable(),
});
export type OnboardingCoverage = z.infer<typeof OnboardingCoverage>;

export const OnboardingStack = z.object({
  languages: z.array(z.string()),
  frameworks: z.array(z.string()),
  package_manager: z.string().nullable(),
  services: z.array(z.string()),
});
export type OnboardingStack = z.infer<typeof OnboardingStack>;

export const OnboardingFolder = z.object({
  path: z.string(),
  files: z.number().int().nonnegative(),
});
export type OnboardingFolder = z.infer<typeof OnboardingFolder>;

export const OnboardingArchitecture = z.object({
  stack: OnboardingStack,
  folders: z.array(OnboardingFolder),
  prose: z.string().nullable(), // markdown, rendered without raw HTML
  diagram: z.string().nullable(), // mermaid
});
export type OnboardingArchitecture = z.infer<typeof OnboardingArchitecture>;

// A ranked indexed file (critical paths and reading path). `reason` is null
// until a generated tour supplies one; the client falls back to `importers`.
export const OnboardingRankedPath = z.object({
  path: z.string(),
  importers: z.number().int().nonnegative(),
  reason: z.string().nullable(),
});
export type OnboardingRankedPath = z.infer<typeof OnboardingRankedPath>;

// `id` is stable and assigned deterministically; the LLM draft may only attach
// a note to an existing id. `command` never comes from model output.
export const OnboardingRunStep = z.object({
  id: z.string(),
  command: z.string(),
  note: z.string().nullable(),
});
export type OnboardingRunStep = z.infer<typeof OnboardingRunStep>;

export const OnboardingFirstTask = z.object({
  title: z.string(),
  description: z.string(),
  paths: z.array(z.string()),
});
export type OnboardingFirstTask = z.infer<typeof OnboardingFirstTask>;

export const OnboardingSections = z.object({
  architecture: OnboardingArchitecture,
  critical_paths: z.array(OnboardingRankedPath),
  run_steps: z.array(OnboardingRunStep),
  reading_path: z.array(OnboardingRankedPath),
  first_tasks: z.array(OnboardingFirstTask),
});
export type OnboardingSections = z.infer<typeof OnboardingSections>;

export const OnboardingTour = z.object({
  status: OnboardingTourStatus,
  reasons: z.array(OnboardingReason),
  coverage: OnboardingCoverage,
  indexed_commit: z.string().nullable(),
  generated_at: z.string().nullable(), // ISO timestamp; null for a live skeleton
  dropped_items: z.number().int().nonnegative(),
  sections: OnboardingSections,
});
export type OnboardingTour = z.infer<typeof OnboardingTour>;

export const OnboardingCloneState = z.enum(['ready', 'cloning', 'missing']);
export type OnboardingCloneState = z.infer<typeof OnboardingCloneState>;

// GET /repos/:id/onboarding and POST /repos/:id/onboarding/generate.
// `stored` = `tour` was read from the DB (false → live skeleton).
export const OnboardingState = z.object({
  clone: OnboardingCloneState,
  stored: z.boolean(),
  tour: OnboardingTour,
  current_indexed_commit: z.string().nullable(),
});
export type OnboardingState = z.infer<typeof OnboardingState>;

// ---- Eval ----
export const EvalPerTrace = z.object({
  name: z.string(),
  pass: z.boolean(),
  expected: z.unknown(),
  actual: z.unknown(),
});
export type EvalPerTrace = z.infer<typeof EvalPerTrace>;

export const EvalRun = z.object({
  recall: z.number().min(0).max(1),
  precision: z.number().min(0).max(1),
  citation_accuracy: z.number().min(0).max(1),
  traces_passed: z.number().int(),
  traces_total: z.number().int(),
  duration_ms: z.number().int(),
  cost_usd: z.number().nullable(),
  per_trace: z.array(EvalPerTrace),
});
export type EvalRun = z.infer<typeof EvalRun>;

export const EvalOwnerKind = z.enum(['skill', 'agent']);
export type EvalOwnerKind = z.infer<typeof EvalOwnerKind>;

export const EvalCase = z.object({
  id: z.string(),
  owner_kind: EvalOwnerKind,
  owner_id: z.string(),
  name: z.string(),
  input_diff: z.string(),
  input_files: z.unknown(),
  input_meta: z.unknown(),
  expected_output: z.unknown(),
  notes: z.string().nullish(),
});
export type EvalCase = z.infer<typeof EvalCase>;

// ---- Memory ----
export const MemoryScope = z.enum(['repo', 'global', 'team']);
export type MemoryScope = z.infer<typeof MemoryScope>;

export const MemoryKind = z.enum([
  'decision',
  'convention',
  'preference',
  'fact',
  'learning',
]);
export type MemoryKind = z.infer<typeof MemoryKind>;

export const MemorySource = z.object({
  pr: z.number().int().nullish(),
  context: z.string(),
});
export type MemorySource = z.infer<typeof MemorySource>;

export const MemoryItem = z.object({
  content: z.string(),
  scope: MemoryScope,
  kind: MemoryKind,
  confidence: z.number().min(0).max(1),
  sources: z.array(MemorySource),
});
export type MemoryItem = z.infer<typeof MemoryItem>;

// ---- Skills ----
export const SkillType = z.enum(['rubric', 'convention', 'security', 'custom']);
export type SkillType = z.infer<typeof SkillType>;

export const SkillSource = z.enum([
  'manual',
  'imported_url',
  'imported_file',
  'extracted',
  'community',
]);
export type SkillSource = z.infer<typeof SkillSource>;

export const Skill = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string(),
  type: SkillType,
  source: SkillSource,
  body: z.string(),
  enabled: z.boolean(),
  version: z.number().int(),
  evidence_files: z.array(z.string()).nullish(),
  /** How many agents link this skill (list/detail responses). */
  agent_count: z.number().int().optional(),
});
export type Skill = z.infer<typeof Skill>;

// Limits shared by the editor and the import flow.
export const SKILL_NAME_MAX = 80;
export const SKILL_DESCRIPTION_MAX = 500;
export const SKILL_BODY_MAX = 64_000;

/** POST /skills. `imported_file` is the confirm step of the import flow. */
export const CreateSkillInput = z.object({
  name: z.string().trim().min(1).max(SKILL_NAME_MAX),
  description: z.string().trim().min(1).max(SKILL_DESCRIPTION_MAX),
  type: SkillType,
  body: z.string().trim().min(1).max(SKILL_BODY_MAX),
  source: z.enum(['manual', 'imported_file']).optional(),
  enabled: z.boolean().optional(),
});
export type CreateSkillInput = z.infer<typeof CreateSkillInput>;

/** PUT /skills/:id. A changed body creates a new immutable version. */
export const UpdateSkillInput = CreateSkillInput.omit({ source: true }).partial();
export type UpdateSkillInput = z.infer<typeof UpdateSkillInput>;

export const SkillVersion = z.object({
  skill_id: z.string(),
  version: z.number().int(),
  body: z.string(),
  created_at: z.string(),
});
export type SkillVersion = z.infer<typeof SkillVersion>;

/** POST /skills/import/preview: a .md, .zip or .skill file, base64-encoded. */
export const SkillImportRequest = z.object({
  filename: z.string().trim().min(1).max(255),
  content_base64: z.string().min(1),
});
export type SkillImportRequest = z.infer<typeof SkillImportRequest>;

/** core = SKILL.md; reference = extra markdown shown only; skipped = never read or run. */
export const SkillImportFileStatus = z.enum(['core', 'reference', 'skipped']);
export type SkillImportFileStatus = z.infer<typeof SkillImportFileStatus>;

export const SkillImportFile = z.object({
  path: z.string(),
  size: z.number().int(),
  status: SkillImportFileStatus,
  reason: z.string().nullish(),
});
export type SkillImportFile = z.infer<typeof SkillImportFile>;

/** Nothing is saved by the preview; the user confirms with POST /skills. */
export const SkillImportPreview = z.object({
  draft: z.object({
    name: z.string(),
    description: z.string(),
    type: SkillType,
    body: z.string(),
  }),
  files: z.array(SkillImportFile),
  warnings: z.array(z.string()),
});
export type SkillImportPreview = z.infer<typeof SkillImportPreview>;

export const CommunitySkill = z.object({
  name: z.string(),
  repo: z.string(),
  stars: z.number().int(),
  lang: z.string(),
  desc: z.string(),
});
export type CommunitySkill = z.infer<typeof CommunitySkill>;

// ---- Conventions ----
// Limits shared by the extractor (server) and the review page (client).
export const CONVENTION_RULE_MAX = 300;
export const CONVENTION_CATEGORY_MAX = 40;

/** pending = not reviewed yet; the user moves it to accepted or rejected (and back). */
export const ConventionStatus = z.enum(['pending', 'accepted', 'rejected']);
export type ConventionStatus = z.infer<typeof ConventionStatus>;

export const ConventionCandidate = z.object({
  id: z.string(),
  rule: z.string(),
  evidence_path: z.string(),
  evidence_snippet: z.string(),
  confidence: z.number().min(0).max(1),
  /** Derived: `status === 'accepted'`. Kept for existing consumers. */
  accepted: z.boolean(),
  status: ConventionStatus,
  category: z.string().nullable(),
  evidence_start_line: z.number().int().nullable(),
  evidence_end_line: z.number().int().nullable(),
  /** GitHub blob link pinned to the scanned commit (branch when the sha is unknown). */
  evidence_url: z.string().url().nullable(),
  created_at: z.string(),
});
export type ConventionCandidate = z.infer<typeof ConventionCandidate>;

/** GET /repos/:id/conventions. `scanned_at` is null when extraction never ran. */
export const ConventionList = z.object({
  items: z.array(ConventionCandidate),
  scanned_at: z.string().nullable(),
});
export type ConventionList = z.infer<typeof ConventionList>;

/** POST /repos/:id/conventions/extract. */
export const ExtractConventionsResult = ConventionList.extend({
  stats: z.object({
    sampled_files: z.number().int(),
    proposed: z.number().int(),
    dropped_no_evidence: z.number().int(),
    skipped_duplicates: z.number().int(),
  }),
});
export type ExtractConventionsResult = z.infer<typeof ExtractConventionsResult>;

/** PATCH /conventions/:id. Editing the rule keeps the evidence. */
export const UpdateConventionInput = z
  .object({
    status: ConventionStatus.optional(),
    rule: z.string().trim().min(1).max(CONVENTION_RULE_MAX).optional(),
  })
  .refine((v) => v.status !== undefined || v.rule !== undefined, {
    message: 'Provide status or rule',
  });
export type UpdateConventionInput = z.infer<typeof UpdateConventionInput>;

/** GET /repos/:id/conventions/skill-draft: built from accepted candidates only. */
export const ConventionSkillDraft = z.object({
  name: z.string(),
  description: z.string(),
  body: z.string(),
  convention_ids: z.array(z.string()),
});
export type ConventionSkillDraft = z.infer<typeof ConventionSkillDraft>;

/** POST /repos/:id/conventions/skill. Type and source are set by the server. */
export const CreateConventionSkillInput = CreateSkillInput.pick({
  name: true,
  description: true,
  body: true,
  enabled: true,
});
export type CreateConventionSkillInput = z.infer<typeof CreateConventionSkillInput>;

// ---- Agents ----
// 'openrouter' routes through the OpenAI-compatible API (OpenAIProvider with a
// custom baseURL) — used by the CI runner for cheap models (DeepSeek/GLM/MiniMax).
export const Provider = z.enum(['openai', 'anthropic', 'openrouter']);
export type Provider = z.infer<typeof Provider>;

// Review execution strategy (matches @devdigest/reviewer-core's ReviewStrategy):
//  - single-pass: send the WHOLE diff in ONE model call (default)
//  - map-reduce:  one model call PER changed file (for very large diffs)
//  - auto:        single-pass, switching to map-reduce when the diff is large
export const ReviewStrategy = z.enum(['single-pass', 'map-reduce', 'auto']);
export type ReviewStrategy = z.infer<typeof ReviewStrategy>;

// CI gate policy — when a review should BLOCK (REQUEST_CHANGES + fail the check)
// vs just comment. Deterministic from finding severities, NOT the model's verdict:
//  - never:    never block, always comment (advisory only)
//  - critical: block iff >=1 CRITICAL finding (default)
//  - warning:  block iff >=1 WARNING or CRITICAL finding
//  - any:      block iff >=1 finding of any severity
export const CiFailOn = z.enum(['never', 'critical', 'warning', 'any']);
export type CiFailOn = z.infer<typeof CiFailOn>;

export const Agent = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string(),
  provider: Provider,
  model: z.string(),
  system_prompt: z.string(),
  output_schema: z.unknown().nullish(),
  enabled: z.boolean(),
  version: z.number().int(),
  strategy: ReviewStrategy.default('single-pass'),
  ci_fail_on: CiFailOn.default('critical'),
  // Inject repo-intel context (repo skeleton + callers + rank note) into this
  // agent's review prompt. Default on; gated again by the global flag.
  repo_intel: z.boolean().default(true),
  /** Number of linked skills (list/detail responses). */
  skill_count: z.number().int().optional(),
});
export type Agent = z.infer<typeof Agent>;

export const AgentSkillLink = z.object({
  agent_id: z.string(),
  skill_id: z.string(),
  order: z.number().int(),
});
export type AgentSkillLink = z.infer<typeof AgentSkillLink>;

/** A linked skill as the agent editor's Skills tab shows it. */
export const AgentSkill = AgentSkillLink.extend({
  name: z.string(),
  description: z.string(),
  type: SkillType,
  enabled: z.boolean(),
  version: z.number().int(),
});
export type AgentSkill = z.infer<typeof AgentSkill>;

// The immutable config snapshot captured in `agent_versions` whenever an agent's
// config changes (everything but `enabled`). Mirrors the shape written by the
// agents repository — provider/model/prompt/output_schema/strategy/gate/repo_intel
// plus the ordered skill ids linked at snapshot time. Used for reproducibility
// (eval replays a past version) and for surfacing an agent's edit history.
export const AgentVersionConfig = z.object({
  provider: Provider,
  model: z.string(),
  system_prompt: z.string(),
  output_schema: z.unknown().nullish(),
  strategy: ReviewStrategy,
  ci_fail_on: CiFailOn,
  repo_intel: z.boolean(),
  skills: z.array(z.string()),
});
export type AgentVersionConfig = z.infer<typeof AgentVersionConfig>;

export const AgentVersion = z.object({
  agent_id: z.string(),
  version: z.number().int(),
  config: AgentVersionConfig,
  created_at: z.string(),
});
export type AgentVersion = z.infer<typeof AgentVersion>;
