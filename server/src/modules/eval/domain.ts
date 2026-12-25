import { createHash } from 'node:crypto';
import type {
  EvalCase,
  EvalCaseDraft,
  EvalCaseInput,
  EvalCaseMeta,
  EvalDraftWarning,
  EvalExpectation,
  EvalRunComparison,
  EvalRunConfig,
  EvalRunDetail,
  EvalRunSkill,
  EvalRunStatus,
  EvalRunSummary,
  FindingCategory,
  Provider,
  ReviewStrategy,
  Severity,
  UnifiedDiff,
} from '@devdigest/shared';
import {
  EVAL_CASES_PER_AGENT_MAX,
  EVAL_DIFF_MAX,
  EVAL_EXPECTATIONS_MAX,
  EVAL_META_BODY_MAX,
  EVAL_META_TITLE_MAX,
  EVAL_NAME_MAX,
} from '@devdigest/shared';
import { buildLineIndex, normaliseEvalPath, overlaps } from '@devdigest/reviewer-core';
import { AppError, ValidationError } from '../../platform/errors.js';
import { EVAL_DRAFT_NAME_MAX } from './constants.js';

/**
 * Domain ring of the eval module (SPEC-05): pure rules for case drafts, case
 * validation, snapshot hashes, run status and cost, and run comparison. No I/O;
 * scoring itself lives in reviewer-core (`scoreCase`, `aggregateRunMetrics`).
 */

// ---------------------------------------------------------------- types

/** A judged finding, as the draft needs it. */
export interface EvalDraftFinding {
  id: string;
  file: string;
  start_line: number;
  end_line: number;
  severity: Severity | null;
  category: FindingCategory | null;
  title: string;
  accepted: boolean;
  dismissed: boolean;
}

export interface EvalDraftAgent {
  id: string;
  name: string;
}

export interface EvalDraftSource {
  finding: EvalDraftFinding;
  agent: EvalDraftAgent;
  prTitle: string;
  prBody: string | null;
  /** The stored GitHub patch of the finding's file (hunks only, no file header). */
  filePatch: string;
  existingCaseId: string | null;
}

/** The agent config an eval run captures at start (mapped from the agent row in `module.ts`). */
export interface EvalAgentConfig {
  id: string;
  name: string;
  version: number;
  provider: Provider;
  model: string;
  system_prompt: string;
  strategy: ReviewStrategy;
}

/** A linked, enabled skill in prompt order. */
export interface EvalSkillInput {
  id: string;
  name: string;
  version: number;
  body: string;
}

/** The frozen copy of one case stored with a run (`eval_run_results.case_snapshot`). */
export interface EvalCaseSnapshot {
  name: string;
  input_diff: string;
  input_meta: EvalCaseMeta | null;
  expectations: EvalExpectation[];
  /**
   * Set when the case's stored expectations did not parse at run start: the run
   * records the case as an `error` result instead of scoring it against nothing.
   */
  expectations_invalid?: true;
}

/** The content a dataset hash covers (spec Versioning: case ids, diffs, meta, expectations). */
export type EvalHashableCase = Pick<EvalCase, 'id' | 'input_diff' | 'input_meta' | 'expectations'>;

export type EvalFinishedStatus = Exclude<EvalRunStatus, 'running'>;

// ---------------------------------------------------------------- drafts

/** Kebab-case name from a finding title, at most `EVAL_DRAFT_NAME_MAX` chars (AC-4). */
export function draftCaseName(title: string): string {
  const kebab = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  const cut = kebab.slice(0, EVAL_DRAFT_NAME_MAX).replace(/-+$/g, '');
  return cut || 'eval-case';
}

/**
 * The single-file diff of a draft (AC-6): the same `diff --git` / `---` / `+++`
 * header that `diffFromPrFiles` writes, followed by the stored patch.
 */
export function singleFileDiff(path: string, patch: string): string {
  return [`diff --git a/${path} b/${path}`, `--- a/${path}`, `+++ b/${path}`, patch].join('\n');
}

/** New-side hunk lines of `file` in `diff`, matching paths after `normaliseEvalPath`. */
function hunkLines(index: Map<string, Set<number>>, file: string): Set<number> {
  const wanted = normaliseEvalPath(file);
  for (const [path, lines] of index) {
    if (normaliseEvalPath(path) === wanted) return lines;
  }
  return new Set<number>();
}

/** True when the inclusive range [start, end] (either order) hits a hunk line of `file`. */
export function rangeInDiff(
  index: Map<string, Set<number>>,
  file: string,
  start: number,
  end: number,
): boolean {
  const lo = Math.min(start, end);
  const hi = Math.max(start, end);
  for (const n of hunkLines(index, file)) if (n >= lo && n <= hi) return true;
  return false;
}

function clip(text: string, max: number): string {
  return text.length > max ? text.slice(0, max) : text;
}

/**
 * A case draft from a judged finding (AC-4…AC-9). Accepted → one `must_find`
 * with the finding's location and informative fields; dismissed → one
 * `must_not_flag` that the user must confirm. Neither → 422. Nothing is
 * persisted. `parseDiff` turns the single-file diff text into hunks (injected:
 * the diff parser is an adapter).
 */
export function buildDraft(
  src: EvalDraftSource,
  parseDiff: (text: string) => UnifiedDiff,
): EvalCaseDraft {
  const { finding } = src;
  if (!finding.accepted && !finding.dismissed) {
    throw new ValidationError('Accept or dismiss the finding first');
  }
  const kind = finding.accepted ? 'must_find' : 'must_not_flag';
  const start = Math.max(1, Math.min(finding.start_line, finding.end_line));
  const end = Math.max(start, finding.start_line, finding.end_line);

  const expectation: EvalExpectation = { kind, file: finding.file, start_line: start, end_line: end };
  if (finding.title) expectation.title = finding.title;
  if (kind === 'must_find') {
    if (finding.severity) expectation.severity = finding.severity;
    if (finding.category) expectation.category = finding.category;
  }

  const inputDiff = singleFileDiff(finding.file, src.filePatch);
  if (inputDiff.length > EVAL_DIFF_MAX) {
    throw new AppError(
      'eval_draft_unavailable',
      `The diff of ${finding.file} is longer than ${EVAL_DIFF_MAX} characters, the eval case limit`,
    );
  }
  const index = buildLineIndex(parseDiff(inputDiff));
  const warnings: EvalDraftWarning[] = rangeInDiff(index, finding.file, start, end)
    ? []
    : ['range_outside_diff'];

  const meta: EvalCaseMeta = { pr_title: clip(src.prTitle, EVAL_META_TITLE_MAX) };
  if (src.prBody) meta.pr_body = clip(src.prBody, EVAL_META_BODY_MAX);

  return {
    agent_id: src.agent.id,
    agent_name: src.agent.name,
    case: {
      name: draftCaseName(finding.title),
      input_diff: inputDiff,
      input_meta: meta,
      expectations: [expectation],
      notes: null,
      source_finding_id: finding.id,
    },
    requires_confirmation: kind === 'must_not_flag',
    warnings,
    existing_case_id: src.existingCaseId,
  };
}

// ---------------------------------------------------------------- validation

/** 422 when an agent already holds `EVAL_CASES_PER_AGENT_MAX` cases (Non-functional: limits). */
export function assertCanAddCase(existingCount: number): void {
  if (existingCount >= EVAL_CASES_PER_AGENT_MAX) {
    throw new ValidationError(`An agent can have at most ${EVAL_CASES_PER_AGENT_MAX} eval cases`);
  }
}

/**
 * Rules a case must satisfy before it is saved (AC-14, AC-15, limits). The
 * contract already parsed the body; the limits are re-checked here so every
 * caller (routes, seed, tests) gets the same 422.
 */
export function validateCaseInput(input: EvalCaseInput, diff: UnifiedDiff): void {
  const name = input.name.trim();
  if (name.length < 1 || name.length > EVAL_NAME_MAX) {
    throw new ValidationError(`name must be 1–${EVAL_NAME_MAX} characters`, { path: ['name'] });
  }
  if (input.input_diff.length < 1 || input.input_diff.length > EVAL_DIFF_MAX) {
    throw new ValidationError(`input_diff must be 1–${EVAL_DIFF_MAX} characters`, { path: ['input_diff'] });
  }
  if (input.expectations.length > EVAL_EXPECTATIONS_MAX) {
    throw new ValidationError(`A case can have at most ${EVAL_EXPECTATIONS_MAX} expectations`, {
      path: ['expectations'],
    });
  }
  const title = input.input_meta?.pr_title;
  if (title !== undefined && title.length > EVAL_META_TITLE_MAX) {
    throw new ValidationError(`input_meta.pr_title must be at most ${EVAL_META_TITLE_MAX} characters`, {
      path: ['input_meta', 'pr_title'],
    });
  }
  const body = input.input_meta?.pr_body;
  if (body !== undefined && body.length > EVAL_META_BODY_MAX) {
    throw new ValidationError(`input_meta.pr_body must be at most ${EVAL_META_BODY_MAX} characters`, {
      path: ['input_meta', 'pr_body'],
    });
  }

  const index = buildLineIndex(diff);
  input.expectations.forEach((e, i) => {
    if (e.kind !== 'must_find') return;
    const end = e.end_line ?? e.start_line;
    if (!rangeInDiff(index, e.file, e.start_line, end)) {
      throw new ValidationError(
        `expectations[${i}]: ${e.file}:${e.start_line}-${end} does not intersect any hunk of that file in the diff, so no finding there could ever match`,
        { path: ['expectations', i] },
      );
    }
  });

  input.expectations.forEach((find, i) => {
    if (find.kind !== 'must_find') return;
    input.expectations.forEach((notFlag, j) => {
      if (notFlag.kind !== 'must_not_flag') return;
      if (overlaps(find, notFlag)) {
        throw new ValidationError(
          `expectations[${i}] (must_find) overlaps expectations[${j}] (must_not_flag)`,
          { path: ['expectations'], indexes: [i, j] },
        );
      }
    });
  });
}

// ---------------------------------------------------------------- hashes

export function sha256Hex(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

/** JSON with object keys sorted at every level and `undefined` values dropped. */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  if (Array.isArray(value)) {
    return `[${value.map((v) => (v === undefined ? 'null' : canonicalJson(v))).join(',')}]`;
  }
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(',')}}`;
}

/**
 * Hash of a dataset snapshot (spec Versioning): case ids, diffs, meta and
 * expectations, in case-id order, as canonical JSON. Key order, list order of
 * the cases and `undefined` vs absent fields do not change it.
 */
export function datasetHash(cases: readonly EvalHashableCase[]): string {
  const content = [...cases]
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .map((c) => ({
      id: c.id,
      input_diff: c.input_diff,
      input_meta: c.input_meta ?? null,
      expectations: c.expectations,
    }));
  return sha256Hex(canonicalJson(content));
}

export function promptSha256(systemPrompt: string): string {
  return sha256Hex(systemPrompt);
}

/** The config snapshot stored on a run (AC-24); `skills` are the enabled linked ones in prompt order. */
export function buildConfigSnapshot(
  agent: EvalAgentConfig,
  skills: readonly EvalSkillInput[],
): EvalRunConfig {
  return {
    agent_id: agent.id,
    agent_name: agent.name,
    agent_version: agent.version,
    provider: agent.provider,
    model: agent.model,
    system_prompt: agent.system_prompt,
    prompt_sha256: promptSha256(agent.system_prompt),
    strategy: agent.strategy,
    skills: skills.map(
      (s): EvalRunSkill => ({ id: s.id, name: s.name, version: s.version, body_sha256: sha256Hex(s.body) }),
    ),
  };
}

// ---------------------------------------------------------------- status + cost

/**
 * Terminal status of a run (AC-29): `completed` when every case was scored,
 * `failed` when none was, otherwise `partial`.
 */
export function runStatus(results: readonly { status: string }[]): EvalFinishedStatus {
  const scored = results.filter((r) => r.status === 'scored').length;
  if (results.length === 0 || scored === 0) return 'failed';
  return scored === results.length ? 'completed' : 'partial';
}

/**
 * Run cost (AC-27): the sum of the known case costs; `cost_complete` is false
 * when any case cost is unknown. A run without results has no cost.
 */
export function runCost(results: readonly { cost_usd: number | null }[]): {
  cost_usd: number | null;
  cost_complete: boolean;
} {
  if (results.length === 0) return { cost_usd: null, cost_complete: true };
  let sum = 0;
  let complete = true;
  for (const r of results) {
    if (r.cost_usd === null) complete = false;
    else sum += r.cost_usd;
  }
  return { cost_usd: sum, cost_complete: complete };
}

// ---------------------------------------------------------------- compare

const COMPARABLE: ReadonlySet<EvalRunStatus> = new Set(['completed', 'partial']);

function toSummary(run: EvalRunDetail): EvalRunSummary {
  const { config: _config, results: _results, ...summary } = run;
  return summary;
}

function delta(base: number | null | undefined, head: number | null | undefined): number | null {
  return base === null || base === undefined || head === null || head === undefined ? null : head - base;
}

function startedBefore(a: EvalRunDetail, b: EvalRunDetail): boolean {
  if (a.started_at !== b.started_at) return Date.parse(a.started_at) < Date.parse(b.started_at);
  return a.id < b.id;
}

/**
 * Compare two finished runs of one agent (AC-49…AC-54), older → newer whatever
 * order they were passed in. Different agents or a run that is not
 * `completed`/`partial` → 422.
 */
export function compareRuns(a: EvalRunDetail, b: EvalRunDetail): EvalRunComparison {
  if (a.agent_id !== b.agent_id) {
    throw new ValidationError('Only runs of the same agent can be compared');
  }
  for (const run of [a, b]) {
    if (!COMPARABLE.has(run.status)) {
      throw new ValidationError(`Run ${run.id} is ${run.status}; only completed or partial runs can be compared`);
    }
  }
  const [base, head] = startedBefore(b, a) ? [b, a] : [a, b];

  const baseSkills = new Map(base.config.skills.map((s) => [s.id, s]));
  const headSkills = new Map(head.config.skills.map((s) => [s.id, s]));
  const ref = (s: EvalRunSkill) => ({ id: s.id, name: s.name });

  const baseResults = new Map(
    base.results.filter((r) => r.case_id !== null).map((r) => [r.case_id as string, r]),
  );
  const caseChanges: EvalRunComparison['case_changes'] = [];
  for (const h of head.results) {
    if (h.case_id === null) continue;
    const prev = baseResults.get(h.case_id);
    if (!prev || prev.pass === null || h.pass === null || prev.pass === h.pass) continue;
    caseChanges.push({ case_id: h.case_id, name: h.case_name, base_pass: prev.pass, head_pass: h.pass });
  }

  return {
    base: toSummary(base),
    head: toSummary(head),
    same_dataset: base.dataset_hash === head.dataset_hash,
    deltas: {
      recall: delta(base.metrics?.recall, head.metrics?.recall),
      precision: delta(base.metrics?.precision, head.metrics?.precision),
      citation_accuracy: delta(base.metrics?.citation_accuracy, head.metrics?.citation_accuracy),
      cost_usd: delta(base.cost_usd, head.cost_usd),
      cases_passed: (head.metrics?.cases_passed ?? 0) - (base.metrics?.cases_passed ?? 0),
    },
    config_diff: {
      provider_changed: base.config.provider !== head.config.provider,
      model_changed: base.config.model !== head.config.model,
      strategy_changed: base.config.strategy !== head.config.strategy,
      prompt:
        base.config.prompt_sha256 !== head.config.prompt_sha256 ||
        base.config.system_prompt !== head.config.system_prompt
          ? { base: base.config.system_prompt, head: head.config.system_prompt }
          : null,
      skills: {
        added: head.config.skills.filter((s) => !baseSkills.has(s.id)).map(ref),
        removed: base.config.skills.filter((s) => !headSkills.has(s.id)).map(ref),
        version_changed: head.config.skills
          .filter((s) => {
            const old = baseSkills.get(s.id);
            return old !== undefined && (old.version !== s.version || old.body_sha256 !== s.body_sha256);
          })
          .map(ref),
      },
    },
    case_changes: caseChanges,
  };
}
