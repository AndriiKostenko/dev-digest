import { describe, it, expect } from 'vitest';
import type { BlastRadius, BriefGeneration, PrIntentRecord, Risk, SmartDiff } from '@devdigest/shared';
import {
  baseInputs,
  buildCallerSets,
  buildChangedRanges,
  capBrief,
  clip,
  inputStatuses,
  isStale,
  mergeCuts,
  normalisePath,
  toPromptInput,
  validateGeneration,
  type BriefSources,
  type ValidationSets,
} from '../src/modules/brief/domain.js';
import { INPUT_REASONS } from '../src/modules/brief/constants.js';
import { BriefGeneration as BriefGenerationSchema } from '@devdigest/shared';

/** SPEC-04 brief domain rules: statuses (AC-33–AC-36), validation (AC-37–AC-39, D7), caps (AC-40, D6). */

const HEAD = 'head-2';

function intent(over: Partial<PrIntentRecord> = {}): PrIntentRecord {
  return {
    pr_id: 'pr-1',
    head_sha: HEAD,
    provider: 'openrouter',
    model: 'm',
    derived_at: '2026-12-12T00:00:00.000Z',
    summary: 'Adds rate limiting.',
    in_scope: ['limiter'],
    out_of_scope: ['auth'],
    confidence: 'high',
    missing_context: [],
    sources: [
      { kind: 'description', ref: '#482', status: 'fetched' },
      { kind: 'linked_issue', ref: '#471', status: 'fetched' },
    ],
    ...over,
  };
}

function blast(over: Partial<BlastRadius> = {}): BlastRadius {
  return {
    changed_symbols: [{ name: 'limit', file: 'src/rl.ts', kind: 'function' }],
    downstream: [
      {
        symbol: 'limit',
        callers: [{ name: 'handler', file: 'src/api/hook.ts', line: 42 }],
        endpoints_affected: ['POST /hook'],
        crons_affected: [],
      },
    ],
    summary: '1 symbol, 1 caller',
    degraded: false,
    degraded_reason: null,
    ...over,
  };
}

const SMART: SmartDiff = {
  groups: [{ role: 'core', files: [{ path: 'src/rl.ts', additions: 3, deletions: 1, finding_lines: [12] }] }],
  split_suggestion: { too_big: false, total_lines: 4, proposed_splits: [] },
};

function sources(over: Partial<BriefSources> = {}): BriefSources {
  return {
    headSha: HEAD,
    description: 'Adds a limiter.',
    fileCount: 2,
    intent: intent(),
    blast: blast(),
    smartDiff: SMART,
    specs: { count: 1, missingReason: null },
    ...over,
  };
}

const byKind = (inputs: ReturnType<typeof baseInputs>) => Object.fromEntries(inputs.map((i) => [i.kind, i]));

describe('baseInputs', () => {
  it('lists the 7 kinds in order, all used when every source is present', () => {
    const inputs = baseInputs(sources());
    expect(inputs.map((i) => i.kind)).toEqual([
      'intent',
      'linked_issue',
      'blast',
      'files',
      'smart_diff',
      'description',
      'specs',
    ]);
    expect(inputs.every((i) => i.status === 'used')).toBe(true);
  });

  it('AC-34: no stored intent → intent missing "not derived yet", linked_issue empty', () => {
    const k = byKind(baseInputs(sources({ intent: null })));
    expect(k.intent).toEqual({ kind: 'intent', status: 'missing', reason: 'not derived yet' });
    expect(k.linked_issue).toEqual({ kind: 'linked_issue', status: 'empty' });
  });

  it('D4: intent for an older head → truncated "derived for an older head"', () => {
    const k = byKind(baseInputs(sources({ intent: intent({ head_sha: 'head-1' }) })));
    expect(k.intent).toEqual({ kind: 'intent', status: 'truncated', reason: 'derived for an older head' });
  });

  it('A4: an intent without linked_issue sources → linked_issue empty', () => {
    const k = byKind(baseInputs(sources({ intent: intent({ sources: [] }) })));
    expect(k.linked_issue!.status).toBe('empty');
  });

  it('a failed intent read → missing "could not be read"', () => {
    const k = byKind(baseInputs(sources({ intent: null, intentFailed: true })));
    expect(k.intent).toEqual({ kind: 'intent', status: 'missing', reason: INPUT_REASONS.unreadable });
  });

  it.each([
    ['no symbols, never indexed', blast({ changed_symbols: [], downstream: [], degraded_reason: 'no_data' }), 'missing', 'no_data'],
    ['no symbols, no reason', blast({ changed_symbols: [], downstream: [] }), 'missing', 'no changed symbols'],
    ['degraded with symbols', blast({ degraded: true, degraded_reason: 'index_partial' }), 'truncated', 'index_partial'],
    ['unavailable', null, 'missing', 'could not be read'],
  ])('AC-35: blast %s', (_name, b, status, reason) => {
    expect(byKind(baseInputs(sources({ blast: b }))).blast).toEqual({ kind: 'blast', status, reason });
  });

  it('no description / no files → empty', () => {
    const k = byKind(baseInputs(sources({ description: '  ', fileCount: 0 })));
    expect(k.description!.status).toBe('empty');
    expect(k.files!.status).toBe('empty');
    expect(k.smart_diff!.status).toBe('empty');
  });

  it('AC-36: no specs → missing with the reason', () => {
    const k = byKind(baseInputs(sources({ specs: { count: 0, missingReason: 'no documents attached to enabled agents' } })));
    expect(k.specs).toEqual({ kind: 'specs', status: 'missing', reason: 'no documents attached to enabled agents' });
  });
});

describe('mergeCuts (AC-33, X7)', () => {
  it('marks cut inputs truncated with the cut, appends to an existing reason, writes tokens', () => {
    const inputs = baseInputs(sources({ intent: intent({ head_sha: 'old' }), blast: null }));
    const merged = mergeCuts(inputs, {
      cuts: { specs: '1 of 2 document(s) dropped', intent: 'source list cut', blast: 'x' },
      tokens: { specs: 7900, intent: 40, files: 12, blast: 9 },
    });
    const k = byKind(merged);
    expect(k.specs).toEqual({ kind: 'specs', status: 'truncated', reason: '1 of 2 document(s) dropped', tokens: 7900 });
    expect(k.intent).toEqual({
      kind: 'intent',
      status: 'truncated',
      reason: 'derived for an older head; source list cut',
      tokens: 40,
    });
    expect(k.files).toEqual({ kind: 'files', status: 'used', tokens: 12 });
    // A missing input stays missing, without tokens.
    expect(k.blast).toEqual({ kind: 'blast', status: 'missing', reason: 'could not be read' });
  });
});

describe('normalisePath (D7, X9)', () => {
  it.each([
    ['./a.ts', 'a.ts'],
    ['/a.ts:10-12', 'a.ts'],
    ['  src/b.ts:7 ', 'src/b.ts'],
    ['src/c.ts', 'src/c.ts'],
  ])('%s → %s', (raw, out) => {
    expect(normalisePath(raw)).toBe(out);
  });
});

describe('buildChangedRanges (X2)', () => {
  it('collects new-side ranges per file; no patch → no ranges; pure deletion → none', () => {
    const ranges = buildChangedRanges([
      { path: 'src/a.ts', patch: '@@ -1,2 +10,3 @@ x\n+a\n-b\n@@ -20 +30 @@\n+c' },
      { path: 'logo.png', patch: null },
      { path: 'old.ts', patch: '@@ -1,3 +0,0 @@\n-a\n-b\n-c' },
    ]);
    expect(ranges.get('src/a.ts')).toEqual([
      { start: 10, end: 12 },
      { start: 30, end: 30 },
    ]);
    expect(ranges.get('logo.png')).toEqual([]);
    expect(ranges.get('old.ts')).toEqual([]);
  });
});

describe('validateGeneration (AC-37–AC-39)', () => {
  const files = [
    { path: 'src/a.ts', patch: '@@ -5,2 +10,3 @@ fn\n+x' },
    { path: 'logo.png', patch: null },
    { path: 'old.ts', patch: '@@ -1,3 +0,0 @@\n-a' },
  ];
  const sets: ValidationSets = {
    changedRanges: buildChangedRanges(files),
    ...buildCallerSets([{ file: 'src/api/hook.ts', line: 42 }]),
  };
  const risk = (refs: string[], title = 't'): Risk => ({
    kind: 'security',
    title,
    explanation: 'e',
    severity: 'high',
    file_refs: refs,
  });
  const gen = (g: Partial<BriefGeneration>): BriefGeneration => ({ summary: 's', risks: [], review_focus: [], ...g });

  it('keeps focus lines inside a new-side range or on a caller line, in model order', () => {
    const v = validateGeneration(
      gen({
        review_focus: [
          { file: 'src/api/hook.ts', line: 42, reason: 'caller' },
          { file: './src/a.ts', line: 12, reason: 'last line of range' },
          { file: 'src/a.ts', line: 10, reason: 'first line' },
        ],
      }),
      sets,
    );
    expect(v.review_focus.map((f) => [f.file, f.line])).toEqual([
      ['src/api/hook.ts', 42],
      ['src/a.ts', 12],
      ['src/a.ts', 10],
    ]);
    expect(v.dropped.review_focus).toBe(0);
  });

  it('drops focus on an old-side-only line, a binary or deleted file, an invented path or a wrong caller line', () => {
    const v = validateGeneration(
      gen({
        review_focus: [
          { file: 'src/a.ts', line: 5, reason: 'old side only' },
          { file: 'src/a.ts', line: 13, reason: 'past the range' },
          { file: 'logo.png', line: 1, reason: 'binary' },
          { file: 'old.ts', line: 1, reason: 'deleted' },
          { file: 'src/invented.ts', line: 1, reason: 'invented' },
          { file: 'src/api/hook.ts', line: 43, reason: 'wrong caller line' },
        ],
      }),
      sets,
    );
    expect(v.review_focus).toEqual([]);
    expect(v.dropped.review_focus).toBe(6);
  });

  it('AC-38: keeps only known refs (normalised, deduped), drops a risk with none left', () => {
    const v = validateGeneration(
      gen({
        risks: [
          risk(['./src/a.ts:10-12', '/src/a.ts', 'src/nope.ts'], 'kept'),
          risk(['logo.png', 'old.ts:3', 'src/api/hook.ts'], 'binary, deleted and caller refs kept'),
          risk(['src/nope.ts'], 'invented'),
          risk([], 'no refs'),
        ],
      }),
      sets,
    );
    expect(v.risks.map((r) => [r.title, r.file_refs])).toEqual([
      ['kept', ['src/a.ts']],
      ['binary, deleted and caller refs kept', ['logo.png', 'old.ts', 'src/api/hook.ts']],
    ]);
    expect(v.dropped.risks).toBe(2);
  });

  it('L1: a focus line of 0, negative or non-integer parses as model output and is dropped and counted', () => {
    const parsed = BriefGenerationSchema.parse({
      summary: 's',
      risks: [],
      review_focus: [
        { file: 'src/a.ts', line: 0, reason: 'file-level remark' },
        { file: 'old.ts', line: 0, reason: 'deleted file' },
        { file: 'src/a.ts', line: -1, reason: 'negative' },
        { file: 'src/a.ts', line: 10.5, reason: 'non-integer inside the range' },
        { file: 'src/a.ts', line: 11, reason: 'kept' },
      ],
    });
    const v = validateGeneration(parsed, sets);
    expect(v.review_focus.map((f) => [f.file, f.line])).toEqual([['src/a.ts', 11]]);
    expect(v.dropped.review_focus).toBe(4);
  });

  it('every item dropped → empty lists and the counts', () => {
    const v = validateGeneration(
      gen({ risks: [risk(['x.ts'])], review_focus: [{ file: 'x.ts', line: 1, reason: 'r' }] }),
      sets,
    );
    expect(v).toEqual({ summary: 's', risks: [], review_focus: [], dropped: { risks: 1, review_focus: 1 } });
  });
});

describe('capBrief (AC-40, D6)', () => {
  it('clips text with "…" and cuts counts in model order without counting them as dropped', () => {
    const longRisk: Risk = {
      kind: 'k'.repeat(50),
      title: 't'.repeat(200),
      explanation: 'e'.repeat(500),
      severity: 'low',
      file_refs: ['a', 'b', 'c', 'd', 'e', 'f'],
    };
    const capped = capBrief({
      summary: 's'.repeat(700),
      risks: Array.from({ length: 10 }, (_, i) => ({ ...longRisk, severity: i === 0 ? 'high' : 'low' })),
      review_focus: Array.from({ length: 12 }, (_, i) => ({ file: 'a.ts', line: i + 1, reason: 'r'.repeat(300) })),
      dropped: { risks: 1, review_focus: 2 },
    });
    expect(capped.summary).toHaveLength(600);
    expect(capped.summary.endsWith('…')).toBe(true);
    expect(capped.risks).toHaveLength(8);
    expect(capped.risks[0]!.severity).toBe('high');
    expect(capped.risks[0]!.kind).toHaveLength(40);
    expect(capped.risks[0]!.title).toHaveLength(120);
    expect(capped.risks[0]!.explanation).toHaveLength(400);
    expect(capped.risks[0]!.file_refs).toEqual(['a', 'b', 'c', 'd', 'e']);
    expect(capped.review_focus).toHaveLength(10);
    expect(capped.review_focus[0]!.line).toBe(1);
    expect(capped.review_focus[0]!.reason).toHaveLength(200);
    expect(capped.dropped).toEqual({ risks: 1, review_focus: 2 });
  });

  it('clip leaves short text as is', () => {
    expect(clip('abc', 3)).toBe('abc');
    expect(clip('abcd', 3)).toBe('ab…');
  });
});

describe('toPromptInput', () => {
  it('gives files hunk headers only, roles and finding lines; linked issues apart from intent sources', () => {
    const input = toPromptInput({
      title: 'T',
      description: 'D',
      files: [
        { path: 'src/rl.ts', additions: 3, deletions: 1, patch: '@@ -1,2 +1,3 @@ fn\n+secret\n-x' },
        { path: 'b.md', additions: 1, deletions: 0, patch: null },
      ],
      intent: intent(),
      blast: blast(),
      smartDiff: SMART,
      specs: [],
    });
    expect(input.files).toEqual([
      { path: 'src/rl.ts', additions: 3, deletions: 1, role: 'core', hunkHeaders: ['@@ -1,2 +1,3 @@ fn'], findingLines: [12] },
      { path: 'b.md', additions: 1, deletions: 0, role: null, hunkHeaders: [], findingLines: [] },
    ]);
    expect(input.totalFiles).toBe(2);
    expect(input.intent!.sources).toEqual([{ kind: 'description', ref: '#482', status: 'fetched' }]);
    expect(input.linkedIssues).toEqual([{ ref: '#471', status: 'fetched' }]);
    expect(input.blast).toMatchObject({
      callers: [{ symbol: 'limit', name: 'handler', file: 'src/api/hook.ts', line: 42 }],
      endpoints: ['POST /hook'],
      degradedReason: null,
    });
  });
});

describe('isStale / inputStatuses', () => {
  it('compares head SHAs', () => {
    expect(isStale('a', 'a')).toBe(false);
    expect(isStale('a', 'b')).toBe(true);
  });
  it('drops reasons and tokens for the log', () => {
    expect(inputStatuses([{ kind: 'specs', status: 'missing', reason: 'r', tokens: 1 }])).toEqual([
      { kind: 'specs', status: 'missing' },
    ]);
  });
});
