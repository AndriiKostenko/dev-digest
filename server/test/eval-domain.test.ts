import { describe, it, expect } from 'vitest';
import type {
  EvalCaseInput,
  EvalCaseResult,
  EvalExpectation,
  EvalRunDetail,
  EvalRunMetrics,
} from '@devdigest/shared';
import {
  EVAL_DIFF_MAX,
  EvalCaseDraft as EvalCaseDraftSchema,
  EvalRunComparison as ComparisonSchema,
} from '@devdigest/shared';
import { parseUnifiedDiff } from '../src/adapters/git/diff-parser.js';
import { AppError, httpStatusOf, ValidationError } from '../src/platform/errors.js';
import {
  assertCanAddCase,
  buildConfigSnapshot,
  buildDraft,
  canonicalJson,
  compareRuns,
  datasetHash,
  draftCaseName,
  promptSha256,
  runCost,
  runStatus,
  singleFileDiff,
  validateCaseInput,
  type EvalDraftSource,
} from '../src/modules/eval/domain.js';
import {
  EVAL_CASE_DEADLINE_MS,
  EVAL_DASHBOARD_RECENT_LIMIT,
  EVAL_HISTORY_LIMIT,
  EVAL_RUN_CONCURRENCY,
} from '../src/modules/eval/constants.js';

// New-side lines 10..14 of src/api.ts (one hunk: 3 context + 2 added).
const PATCH = [
  '@@ -10,3 +10,5 @@ export function handler() {',
  ' const a = 1;',
  ' const b = 2;',
  '+const url = req.query.url;',
  '+await fetch(url);',
  ' return a + b;',
].join('\n');

function source(over: Partial<EvalDraftSource['finding']> = {}, rest: Partial<EvalDraftSource> = {}): EvalDraftSource {
  return {
    finding: {
      id: 'f-1',
      file: 'src/api.ts',
      start_line: 12,
      end_line: 13,
      severity: 'CRITICAL',
      category: 'security',
      title: 'SSRF: fetch of a user-controlled URL!',
      accepted: true,
      dismissed: false,
      ...over,
    },
    agent: { id: 'agent-1', name: 'Security Reviewer' },
    prTitle: 'Add proxy endpoint',
    prBody: 'Fetches a URL for the client.',
    filePatch: PATCH,
    existingCaseId: null,
    ...rest,
  };
}

const DIFF_TEXT = singleFileDiff('src/api.ts', PATCH);
const DIFF = parseUnifiedDiff(DIFF_TEXT);

function caseInput(expectations: EvalExpectation[], over: Partial<EvalCaseInput> = {}): EvalCaseInput {
  return { name: 'ssrf', input_diff: DIFF_TEXT, input_meta: null, expectations, ...over };
}

function expectValidation(fn: () => unknown, message: RegExp): void {
  try {
    fn();
  } catch (e) {
    expect(e).toBeInstanceOf(ValidationError);
    expect((e as Error).message).toMatch(message);
    return;
  }
  throw new Error('expected a ValidationError');
}

describe('eval constants', () => {
  it('match the spec', () => {
    expect(EVAL_RUN_CONCURRENCY).toBe(2);
    expect(EVAL_CASE_DEADLINE_MS).toBe(120_000);
    expect(EVAL_HISTORY_LIMIT).toBe(50);
    expect(EVAL_DASHBOARD_RECENT_LIMIT).toBe(20);
  });
});

describe('buildDraft (V7)', () => {
  it('accepted finding → one must_find with location, severity, category, title; meta from the PR (AC-4)', () => {
    const draft = buildDraft(source(), parseUnifiedDiff);
    expect(EvalCaseDraftSchema.safeParse(draft).success).toBe(true);
    expect(draft.case.expectations).toEqual([
      {
        kind: 'must_find',
        file: 'src/api.ts',
        start_line: 12,
        end_line: 13,
        severity: 'CRITICAL',
        category: 'security',
        title: 'SSRF: fetch of a user-controlled URL!',
      },
    ]);
    expect(draft.case.name).toBe('ssrf-fetch-of-a-user-controlled-url');
    expect(draft.case.input_meta).toEqual({ pr_title: 'Add proxy endpoint', pr_body: 'Fetches a URL for the client.' });
    expect(draft.case.source_finding_id).toBe('f-1');
    expect(draft.requires_confirmation).toBe(false);
    expect(draft.warnings).toEqual([]);
    expect(draft.agent_id).toBe('agent-1');
    expect(draft.agent_name).toBe('Security Reviewer');
    expect(draft.existing_case_id).toBeNull();
  });

  it('dismissed finding → must_not_flag with the range and requires_confirmation (AC-5)', () => {
    const draft = buildDraft(source({ accepted: false, dismissed: true }), parseUnifiedDiff);
    const [e] = draft.case.expectations;
    expect(e).toMatchObject({ kind: 'must_not_flag', file: 'src/api.ts', start_line: 12, end_line: 13 });
    expect(draft.requires_confirmation).toBe(true);
  });

  it('neither accepted nor dismissed → ValidationError', () => {
    expectValidation(
      () => buildDraft(source({ accepted: false, dismissed: false }), parseUnifiedDiff),
      /Accept or dismiss/,
    );
  });

  it('the diff is the single file header plus its patch (AC-6)', () => {
    const draft = buildDraft(source(), parseUnifiedDiff);
    expect(draft.case.input_diff).toBe(
      ['diff --git a/src/api.ts b/src/api.ts', '--- a/src/api.ts', '+++ b/src/api.ts', PATCH].join('\n'),
    );
    const parsed = parseUnifiedDiff(draft.case.input_diff);
    expect(parsed.files.map((f) => f.path)).toEqual(['src/api.ts']);
  });

  it('a range outside every hunk carries range_outside_diff (AC-8)', () => {
    const draft = buildDraft(source({ start_line: 40, end_line: 42 }), parseUnifiedDiff);
    expect(draft.warnings).toEqual(['range_outside_diff']);
  });

  it('a file diff over EVAL_DIFF_MAX → eval_draft_unavailable naming the file and the limit, no clipping (AC-7)', () => {
    const huge = `@@ -1,1 +1,1 @@\n+${'x'.repeat(EVAL_DIFF_MAX)}`;
    try {
      buildDraft(source({}, { filePatch: huge }), parseUnifiedDiff);
    } catch (e) {
      expect(e).toBeInstanceOf(AppError);
      expect((e as AppError).code).toBe('eval_draft_unavailable');
      expect(httpStatusOf(e as AppError)).toBe(422);
      expect((e as Error).message).toContain('src/api.ts');
      expect((e as Error).message).toContain(String(EVAL_DIFF_MAX));
      return;
    }
    throw new Error('expected an AppError');
  });

  it('a file diff of exactly EVAL_DIFF_MAX chars still drafts', () => {
    const header = singleFileDiff('src/api.ts', '').length;
    const patch = `@@ -1,1 +1,1 @@\n+${'x'.repeat(EVAL_DIFF_MAX - header - '@@ -1,1 +1,1 @@\n+'.length)}`;
    const draft = buildDraft(source({ start_line: 1, end_line: 1 }, { filePatch: patch }), parseUnifiedDiff);
    expect(draft.case.input_diff.length).toBe(EVAL_DIFF_MAX);
    expect(EvalCaseDraftSchema.safeParse(draft).success).toBe(true);
  });

  it('passes the existing case id through (AC-9)', () => {
    const draft = buildDraft(source({}, { existingCaseId: 'case-9' }), parseUnifiedDiff);
    expect(draft.existing_case_id).toBe('case-9');
  });

  it('swaps reversed lines and omits a missing PR body', () => {
    const draft = buildDraft(source({ start_line: 13, end_line: 12 }, { prBody: null }), parseUnifiedDiff);
    expect(draft.case.expectations[0]).toMatchObject({ start_line: 12, end_line: 13 });
    expect(draft.case.input_meta).toEqual({ pr_title: 'Add proxy endpoint' });
  });

  it('names are kebab-case and at most 60 chars', () => {
    const name = draftCaseName('A very long finding title '.repeat(10));
    expect(name.length).toBeLessThanOrEqual(60);
    expect(name).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
    expect(draftCaseName('!!!')).toBe('eval-case');
  });
});

describe('validateCaseInput (V8)', () => {
  const find: EvalExpectation = { kind: 'must_find', file: 'src/api.ts', start_line: 12, end_line: 13 };

  it('accepts a must_find inside a hunk, also with a b/ path prefix and a missing end_line', () => {
    expect(() => validateCaseInput(caseInput([find]), DIFF)).not.toThrow();
    expect(() =>
      validateCaseInput(caseInput([{ kind: 'must_find', file: 'b/src/api.ts', start_line: 13 }]), DIFF),
    ).not.toThrow();
  });

  it('accepts an expect-clean case', () => {
    expect(() => validateCaseInput(caseInput([]), DIFF)).not.toThrow();
  });

  it('a must_find outside every hunk → 422 naming the index (AC-14)', () => {
    const outside: EvalExpectation = { kind: 'must_find', file: 'src/api.ts', start_line: 30, end_line: 31 };
    expectValidation(() => validateCaseInput(caseInput([find, outside]), DIFF), /expectations\[1\]/);
    const otherFile: EvalExpectation = { kind: 'must_find', file: 'src/other.ts', start_line: 12 };
    expectValidation(() => validateCaseInput(caseInput([otherFile]), DIFF), /expectations\[0\]/);
  });

  it('a must_not_flag outside the hunks is allowed', () => {
    const notFlag: EvalExpectation = { kind: 'must_not_flag', file: 'src/api.ts', start_line: 80 };
    expect(() => validateCaseInput(caseInput([notFlag]), DIFF)).not.toThrow();
  });

  it('overlapping must_find and must_not_flag → 422 naming both indexes (AC-15)', () => {
    const notFlag: EvalExpectation = { kind: 'must_not_flag', file: 'src/api.ts', start_line: 13, end_line: 14 };
    expectValidation(
      () => validateCaseInput(caseInput([notFlag, find]), DIFF),
      /expectations\[1\].*expectations\[0\]/,
    );
  });

  it('limits → 422', () => {
    expectValidation(() => validateCaseInput(caseInput([], { name: 'x'.repeat(81) }), DIFF), /name/);
    expectValidation(() => validateCaseInput(caseInput([], { input_diff: 'x'.repeat(100_001) }), DIFF), /input_diff/);
    expectValidation(
      () => validateCaseInput(caseInput(Array.from({ length: 51 }, () => find)), DIFF),
      /at most 50 expectations/,
    );
    expectValidation(
      () => validateCaseInput(caseInput([], { input_meta: { pr_title: 't'.repeat(301) } }), DIFF),
      /pr_title/,
    );
    expectValidation(
      () => validateCaseInput(caseInput([], { input_meta: { pr_body: 'b'.repeat(20_001) } }), DIFF),
      /pr_body/,
    );
  });

  it('caps an agent at 200 cases', () => {
    expect(() => assertCanAddCase(199)).not.toThrow();
    expectValidation(() => assertCanAddCase(200), /at most 200/);
  });
});

describe('hashes', () => {
  const caseA = {
    id: 'a',
    input_diff: 'diff a',
    input_meta: { pr_title: 'T', pr_body: 'B' },
    expectations: [{ kind: 'must_find' as const, file: 'x.ts', start_line: 1, end_line: 2 }],
  };
  const caseB = { id: 'b', input_diff: 'diff b', input_meta: null, expectations: [] };

  it('dataset hash is stable under key order and case order', () => {
    const reordered = {
      expectations: [{ end_line: 2, start_line: 1, file: 'x.ts', kind: 'must_find' as const }],
      input_meta: { pr_body: 'B', pr_title: 'T' },
      input_diff: 'diff a',
      id: 'a',
    };
    expect(datasetHash([caseA, caseB])).toBe(datasetHash([caseB, reordered]));
    expect(datasetHash([caseA, caseB])).toMatch(/^[0-9a-f]{64}$/);
  });

  it('dataset hash changes with content and treats missing meta as null', () => {
    expect(datasetHash([caseA])).not.toBe(datasetHash([{ ...caseA, input_diff: 'diff a2' }]));
    expect(datasetHash([{ ...caseB, input_meta: undefined }])).toBe(datasetHash([caseB]));
  });

  it('canonical JSON sorts keys and drops undefined', () => {
    expect(canonicalJson({ b: 1, a: { d: undefined, c: [2, 1] } })).toBe('{"a":{"c":[2,1]},"b":1}');
  });

  it('config snapshot carries the prompt hash and skill body hashes (AC-24)', () => {
    const config = buildConfigSnapshot(
      {
        id: 'agent-1',
        name: 'Security Reviewer',
        version: 7,
        provider: 'openai',
        model: 'gpt-4o-mini',
        system_prompt: 'Find bugs.',
        strategy: 'single-pass',
      },
      [{ id: 's1', name: 'owasp', version: 3, body: 'Check injection.' }],
    );
    expect(config).toMatchObject({ agent_id: 'agent-1', agent_version: 7, model: 'gpt-4o-mini', strategy: 'single-pass' });
    expect(config.prompt_sha256).toBe(promptSha256('Find bugs.'));
    expect(config.prompt_sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(config.skills).toEqual([
      { id: 's1', name: 'owasp', version: 3, body_sha256: promptSha256('Check injection.') },
    ]);
  });
});

describe('runStatus and runCost (V11)', () => {
  it('completed when nothing errored, partial when some did, failed when all did (AC-29)', () => {
    expect(runStatus([{ status: 'scored' }, { status: 'scored' }])).toBe('completed');
    expect(runStatus([{ status: 'scored' }, { status: 'error' }])).toBe('partial');
    expect(runStatus([{ status: 'error' }, { status: 'error' }])).toBe('failed');
    expect(runStatus([])).toBe('failed');
  });

  it('sums known costs and flags an unknown one (AC-27)', () => {
    expect(runCost([{ cost_usd: 0.01 }, { cost_usd: 0.02 }])).toEqual({
      cost_usd: expect.closeTo(0.03, 10),
      cost_complete: true,
    });
    expect(runCost([{ cost_usd: 0.01 }, { cost_usd: null }])).toEqual({ cost_usd: 0.01, cost_complete: false });
    expect(runCost([])).toEqual({ cost_usd: null, cost_complete: true });
  });
});

// ---------------------------------------------------------------- compare

function metrics(over: Partial<EvalRunMetrics> = {}): EvalRunMetrics {
  return {
    recall: 0.5,
    precision: 0.5,
    citation_accuracy: 1,
    invalid_citations: 0,
    cases_total: 2,
    cases_scored: 2,
    cases_passed: 1,
    cases_errored: 0,
    must_find_total: 2,
    must_find_matched: 1,
    true_positives: 1,
    must_not_flag_hits: 0,
    duplicates: 0,
    unexpected: 1,
    ...over,
  };
}

function result(caseId: string | null, name: string, pass: boolean | null): EvalCaseResult {
  return {
    case_id: caseId,
    case_name: name,
    status: pass === null ? 'error' : 'scored',
    pass,
    expectations: [],
    findings: [],
    dropped: [],
    recall: null,
    precision: null,
    invalid_citations: 0,
    cost_usd: 0.01,
    duration_ms: 10,
    error: pass === null ? 'timeout' : null,
  };
}

function run(over: Partial<EvalRunDetail> = {}): EvalRunDetail {
  const config = {
    agent_id: 'agent-1',
    agent_name: 'Security Reviewer',
    agent_version: 7,
    provider: 'openai' as const,
    model: 'gpt-4o-mini',
    system_prompt: 'Find bugs.',
    prompt_sha256: promptSha256('Find bugs.'),
    strategy: 'single-pass' as const,
    skills: [
      { id: 's1', name: 'owasp', version: 1, body_sha256: 'h1' },
      { id: 's2', name: 'secrets', version: 1, body_sha256: 'h2' },
    ],
  };
  return {
    id: 'run-1',
    agent_id: 'agent-1',
    agent_name: 'Security Reviewer',
    status: 'completed',
    started_at: '2026-12-01T10:00:00.000Z',
    finished_at: '2026-12-01T10:01:00.000Z',
    agent_version: 7,
    model: 'gpt-4o-mini',
    provider: 'openai',
    prompt_sha256: config.prompt_sha256,
    dataset_version: 3,
    dataset_hash: 'hash-3',
    progress: { done: 2, total: 2 },
    metrics: metrics(),
    cost_usd: 0.02,
    cost_complete: true,
    duration_ms: 60_000,
    error: null,
    config,
    results: [result('c1', 'case-one', true), result('c2', 'case-two', false)],
    ...over,
  };
}

describe('compareRuns', () => {
  const older = run();
  const newer = run({
    id: 'run-2',
    started_at: '2026-12-02T10:00:00.000Z',
    agent_version: 8,
    metrics: metrics({ recall: 1, precision: 0.75, cases_passed: 2 }),
    cost_usd: 0.05,
    config: {
      ...older.config,
      agent_version: 8,
      model: 'gpt-4o',
      system_prompt: 'Find bugs.\nAlso report missing validation.',
      prompt_sha256: promptSha256('Find bugs.\nAlso report missing validation.'),
      skills: [
        { id: 's1', name: 'owasp', version: 2, body_sha256: 'h1b' },
        { id: 's3', name: 'ssrf', version: 1, body_sha256: 'h3' },
      ],
    },
    results: [result('c1', 'case-one', true), result('c2', 'case-two', true)],
  });

  it('orders older → newer whatever the argument order (AC-49)', () => {
    const cmp = compareRuns(newer, older);
    expect(cmp.base.id).toBe('run-1');
    expect(cmp.head.id).toBe('run-2');
    expect(ComparisonSchema.safeParse(cmp).success).toBe(true);
    expect(cmp.base).not.toHaveProperty('config');
    expect(cmp.base).not.toHaveProperty('results');
  });

  it('computes signed deltas (AC-49)', () => {
    const { deltas } = compareRuns(older, newer);
    expect(deltas.recall).toBeCloseTo(0.5);
    expect(deltas.precision).toBeCloseTo(0.25);
    expect(deltas.citation_accuracy).toBe(0);
    expect(deltas.cost_usd).toBeCloseTo(0.03);
    expect(deltas.cases_passed).toBe(1);
  });

  it('null ratios give a null delta', () => {
    const cmp = compareRuns(older, run({ id: 'run-2', started_at: '2026-12-02T10:00:00.000Z', metrics: metrics({ recall: null }), cost_usd: null }));
    expect(cmp.deltas.recall).toBeNull();
    expect(cmp.deltas.cost_usd).toBeNull();
  });

  it('config diff: prompt pair only when prompts differ; model; skills added/removed/changed (AC-50, AC-51)', () => {
    const cmp = compareRuns(older, newer);
    expect(cmp.config_diff.model_changed).toBe(true);
    expect(cmp.config_diff.provider_changed).toBe(false);
    expect(cmp.config_diff.strategy_changed).toBe(false);
    expect(cmp.config_diff.prompt).toEqual({
      base: 'Find bugs.',
      head: 'Find bugs.\nAlso report missing validation.',
    });
    expect(cmp.config_diff.skills).toEqual({
      added: [{ id: 's3', name: 'ssrf' }],
      removed: [{ id: 's2', name: 'secrets' }],
      version_changed: [{ id: 's1', name: 'owasp' }],
    });
    const same = compareRuns(older, run({ id: 'run-2', started_at: '2026-12-02T10:00:00.000Z' }));
    expect(same.config_diff.prompt).toBeNull();
    expect(same.config_diff.skills).toEqual({ added: [], removed: [], version_changed: [] });
  });

  it('a skill body change without a version bump counts as changed', () => {
    const edited = run({
      id: 'run-2',
      started_at: '2026-12-02T10:00:00.000Z',
      config: { ...older.config, skills: [{ id: 's1', name: 'owasp', version: 1, body_sha256: 'edited' }, older.config.skills[1]!] },
    });
    expect(compareRuns(older, edited).config_diff.skills.version_changed).toEqual([{ id: 's1', name: 'owasp' }]);
  });

  it('same_dataset follows the dataset hash (AC-52)', () => {
    expect(compareRuns(older, newer).same_dataset).toBe(true);
    const other = run({ id: 'run-2', started_at: '2026-12-02T10:00:00.000Z', dataset_version: 5, dataset_hash: 'hash-5' });
    expect(compareRuns(older, other).same_dataset).toBe(false);
  });

  it('lists flipped cases present in both runs only (AC-53)', () => {
    const head = run({
      id: 'run-2',
      started_at: '2026-12-02T10:00:00.000Z',
      results: [result('c2', 'case-two', true), result('c3', 'case-three', false), result(null, 'deleted', false)],
    });
    expect(compareRuns(older, head).case_changes).toEqual([
      { case_id: 'c2', name: 'case-two', base_pass: false, head_pass: true },
    ]);
  });

  it('partial runs compare; errored cases are not flips (AC-56)', () => {
    const partial = run({
      id: 'run-2',
      status: 'partial',
      started_at: '2026-12-02T10:00:00.000Z',
      metrics: metrics({ cases_scored: 1, cases_errored: 1, cases_passed: 1 }),
      results: [result('c1', 'case-one', true), result('c2', 'case-two', null)],
    });
    const cmp = compareRuns(older, partial);
    expect(cmp.head.status).toBe('partial');
    expect(cmp.head.metrics?.cases_scored).toBe(1);
    expect(cmp.case_changes).toEqual([]);
  });

  it('different agents or an unfinished run → 422 (AC-54)', () => {
    expectValidation(() => compareRuns(older, run({ id: 'run-2', agent_id: 'agent-2' })), /same agent/);
    expectValidation(() => compareRuns(older, run({ id: 'run-2', status: 'running' })), /running/);
    expectValidation(() => compareRuns(run({ status: 'failed' }), newer), /failed/);
  });
});
