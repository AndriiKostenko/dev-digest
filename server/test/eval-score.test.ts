import { describe, it, expect } from 'vitest';
import type { EvalExpectation, Finding } from '@devdigest/shared';
import {
  aggregateRunMetrics,
  groundFindings,
  normaliseEvalPath,
  overlaps,
  scoreCase,
  type AggregatableCaseResult,
  type CaseScore,
} from '@devdigest/reviewer-core';
import { parseUnifiedDiff } from '../src/adapters/git/diff-parser.js';

/**
 * SPEC-05 scorer (V1–V3): Definitions (overlap), Scoring rule 1–6 and Run metrics.
 * Pure engine code exercised from the server suite so `verify:l06` stays one vitest run.
 */

let seq = 0;
function finding(file: string, start: number, end = start, title = `t${++seq}`): Finding {
  return {
    id: `f${seq}`,
    severity: 'WARNING',
    category: 'security',
    title,
    file,
    start_line: start,
    end_line: end,
    rationale: 'r',
    confidence: 0.9,
    kind: 'finding',
  };
}

const mustFind = (file: string, start: number, end?: number): EvalExpectation => ({
  kind: 'must_find',
  file,
  start_line: start,
  ...(end !== undefined ? { end_line: end } : {}),
});
const mustNotFlag = (file: string, start: number, end?: number): EvalExpectation => ({
  kind: 'must_not_flag',
  file,
  start_line: start,
  ...(end !== undefined ? { end_line: end } : {}),
});

/** All grounded: raw === grounded. */
const score = (expectations: EvalExpectation[], grounded: Finding[]): CaseScore =>
  scoreCase({ expectations, raw: grounded, grounded });

const scored = (s: CaseScore): AggregatableCaseResult => ({ status: 'scored', ...s });
const errored: AggregatableCaseResult = {
  status: 'error',
  pass: null,
  expectations: [],
  findings: [],
  invalid_citations: 0,
};

describe('normaliseEvalPath', () => {
  it('strips exactly one leading ./, a/ or b/ and is case-sensitive', () => {
    expect(normaliseEvalPath('./src/x.ts')).toBe('src/x.ts');
    expect(normaliseEvalPath('a/src/x.ts')).toBe('src/x.ts');
    expect(normaliseEvalPath('b/src/x.ts')).toBe('src/x.ts');
    expect(normaliseEvalPath('b/a/src/x.ts')).toBe('a/src/x.ts');
    expect(normaliseEvalPath('src/x.ts')).toBe('src/x.ts');
    expect(normaliseEvalPath('Src/x.ts')).toBe('Src/x.ts');
    expect(normaliseEvalPath('ab/x.ts')).toBe('ab/x.ts');
  });
});

describe('overlaps (V1, AC-32, AC-33)', () => {
  it('matches the same file with overlapping inclusive ranges', () => {
    expect(overlaps(finding('src/x.ts', 10, 12), mustFind('src/x.ts', 12, 20))).toBe(true);
    expect(overlaps(finding('src/x.ts', 5), mustFind('src/x.ts', 5))).toBe(true);
    expect(overlaps(finding('./src/x.ts', 5), mustFind('b/src/x.ts', 5))).toBe(true);
  });

  it('does not match a different file, adjacent lines or no overlap', () => {
    expect(overlaps(finding('src/y.ts', 10), mustFind('src/x.ts', 10))).toBe(false);
    expect(overlaps(finding('src/x.ts', 9), mustFind('src/x.ts', 10, 12))).toBe(false);
    expect(overlaps(finding('src/x.ts', 13), mustFind('src/x.ts', 10, 12))).toBe(false);
    expect(overlaps(finding('src/x.ts', 40, 50), mustFind('src/x.ts', 10, 12))).toBe(false);
    expect(overlaps(finding('SRC/x.ts', 10), mustFind('src/x.ts', 10))).toBe(false);
  });

  it('treats a missing end_line as one line and a reversed finding range as min/max', () => {
    expect(overlaps(finding('src/x.ts', 11), mustFind('src/x.ts', 10))).toBe(false);
    expect(overlaps(finding('src/x.ts', 12, 8), mustFind('src/x.ts', 10))).toBe(true);
  });
});

describe('scoreCase (V1, V2)', () => {
  it('same file + overlap: expectation matched, finding true_positive, case passes', () => {
    const s = score([mustFind('src/x.ts', 10, 12)], [finding('src/x.ts', 11)]);
    expect(s.expectations[0]!.outcome).toBe('matched');
    expect(s.findings.map((f) => f.class)).toEqual(['true_positive']);
    expect(s.pass).toBe(true);
    expect(s.recall).toBe(1);
    expect(s.precision).toBe(1);
  });

  it('different file or no overlap: missed, unexpected, case fails (AC-33, AC-36)', () => {
    const s = score([mustFind('src/x.ts', 10, 12)], [finding('src/y.ts', 11), finding('src/x.ts', 13)]);
    expect(s.expectations[0]!.outcome).toBe('missed');
    expect(s.findings.map((f) => f.class)).toEqual(['unexpected', 'unexpected']);
    expect(s.pass).toBe(false);
    expect(s.recall).toBe(0);
    expect(s.precision).toBe(0);
  });

  it('a must_not_flag hit is a false positive that lowers precision and fails the case (AC-34)', () => {
    const exps = [mustFind('src/x.ts', 10), mustNotFlag('src/x.ts', 30, 32)];
    const s = score(exps, [finding('src/x.ts', 10), finding('src/x.ts', 31)]);
    expect(s.findings.map((f) => f.class)).toEqual(['true_positive', 'must_not_flag_hit']);
    expect(s.expectations.map((e) => e.outcome)).toEqual(['matched', 'violated']);
    expect(s.precision).toBe(0.5);
    expect(s.recall).toBe(1);
    expect(s.pass).toBe(false);

    const clean = score(exps, [finding('src/x.ts', 10)]);
    expect(clean.expectations.map((e) => e.outcome)).toEqual(['matched', 'clear']);
    expect(clean.pass).toBe(true);
  });

  it('a finding overlapping both a must_not_flag and a must_find is a must_not_flag_hit (rule 1)', () => {
    const s = score([mustFind('src/x.ts', 10, 20), mustNotFlag('src/x.ts', 15)], [finding('src/x.ts', 15)]);
    expect(s.findings[0]!.class).toBe('must_not_flag_hit');
    expect(s.expectations.map((e) => e.outcome)).toEqual(['missed', 'violated']);
    expect(s.pass).toBe(false);
  });

  it('two findings on one must_find: one true_positive and one duplicate (AC-35)', () => {
    const s = score([mustFind('src/x.ts', 10, 20)], [finding('src/x.ts', 18, 18, 'b'), finding('src/x.ts', 12, 12, 'a')]);
    // Ordered by (file, start_line, end_line, title): the line-12 finding is assigned.
    expect(s.findings.map((f) => [f.start_line, f.class])).toEqual([
      [12, 'true_positive'],
      [18, 'duplicate'],
    ]);
    expect(s.precision).toBe(0.5);
    expect(s.pass).toBe(false);
  });

  it('one wide finding satisfies only one of two must_find expectations (one-to-one)', () => {
    const s = score([mustFind('src/x.ts', 10), mustFind('src/x.ts', 20)], [finding('src/x.ts', 5, 25)]);
    expect(s.expectations.map((e) => e.outcome)).toEqual(['matched', 'missed']);
    expect(s.recall).toBe(0.5);
    expect(s.pass).toBe(false);
  });

  it('expect-clean: zero grounded findings passes, one or more fails (AC-37)', () => {
    const pass = score([], []);
    expect(pass.pass).toBe(true);
    expect(pass.recall).toBeNull();
    expect(pass.precision).toBeNull();

    const fail = score([], [finding('src/x.ts', 3)]);
    expect(fail.pass).toBe(false);
    expect(fail.findings[0]!.class).toBe('unexpected');
    expect(fail.precision).toBe(0);
  });

  it('counts invalid citations even when the dropped finding would have matched (AC-39, AC-41)', () => {
    const diff = parseUnifiedDiff(
      [
        'diff --git a/src/x.ts b/src/x.ts',
        '--- a/src/x.ts',
        '+++ b/src/x.ts',
        '@@ -1,2 +1,3 @@',
        ' const a = 1;',
        '+const key = "demo_live_0000";',
        ' const b = 2;',
        '',
      ].join('\n'),
    );
    // Wider than the engine's citation limit: dropped by grounding, though it overlaps the expectation.
    const wide = finding('src/x.ts', 1, 600);
    const real = finding('src/x.ts', 2);
    const raw = [wide, real];
    const { kept } = groundFindings(raw, diff);
    expect(kept).toEqual([real]);

    const s = scoreCase({ expectations: [mustFind('src/x.ts', 2)], raw, grounded: kept });
    expect(s.invalid_citations).toBe(1);
    expect(s.findings).toHaveLength(1);
    expect(s.findings[0]!.class).toBe('true_positive');

    const onlyDropped = scoreCase({ expectations: [mustFind('src/x.ts', 2)], raw: [wide], grounded: [] });
    expect(onlyDropped.invalid_citations).toBe(1);
    expect(onlyDropped.expectations[0]!.outcome).toBe('missed');
    expect(onlyDropped.precision).toBeNull();
  });

  it('is deterministic: the same input twice gives deep-equal output (AC-40)', () => {
    const exps = [mustFind('src/x.ts', 10, 20), mustNotFlag('src/y.ts', 4), mustFind('src/z.ts', 1)];
    const grounded = [
      finding('src/x.ts', 15, 15, 'same'),
      finding('src/x.ts', 15, 15, 'same'),
      finding('src/y.ts', 4),
      finding('src/a.ts', 9),
    ];
    const input = { expectations: exps, raw: [...grounded, finding('src/q.ts', 1)], grounded };
    const a = scoreCase(input);
    const b = scoreCase(structuredClone(input));
    expect(b).toEqual(a);
    expect(aggregateRunMetrics([scored(a)])).toEqual(aggregateRunMetrics([scored(b)]));
  });
});

describe('aggregateRunMetrics (V3, AC-38)', () => {
  it('micro-averages over scored cases and excludes errored cases', () => {
    const c1 = score([mustFind('src/x.ts', 10), mustFind('src/x.ts', 20)], [finding('src/x.ts', 10), finding('src/x.ts', 50)]);
    const c2 = score([mustNotFlag('src/y.ts', 1)], [finding('src/y.ts', 1)]);
    const c3 = score([mustFind('src/z.ts', 3)], [finding('src/z.ts', 3), finding('src/z.ts', 3)]);
    const c4 = score([], []);
    const c5 = scoreCase({ expectations: [], raw: [finding('src/q.ts', 9)], grounded: [] });

    const m = aggregateRunMetrics([scored(c1), scored(c2), errored, scored(c3), scored(c4), scored(c5)]);
    expect(m).toEqual({
      recall: 2 / 3,
      precision: 2 / 5,
      citation_accuracy: 5 / 6,
      invalid_citations: 1,
      cases_total: 6,
      cases_scored: 5,
      cases_passed: 2,
      cases_errored: 1,
      must_find_total: 3,
      must_find_matched: 2,
      true_positives: 2,
      must_not_flag_hits: 1,
      duplicates: 1,
      unexpected: 1,
    });
  });

  it('uses null for every 0/0 ratio', () => {
    const m = aggregateRunMetrics([scored(score([], [])), errored]);
    expect(m.recall).toBeNull();
    expect(m.precision).toBeNull();
    expect(m.citation_accuracy).toBeNull();
    expect(m.cases_scored).toBe(1);
    expect(m.cases_passed).toBe(1);

    // Zero findings everywhere with a must_find: recall 0, precision and citation accuracy null.
    const none = aggregateRunMetrics([scored(score([mustFind('src/x.ts', 1)], []))]);
    expect(none.recall).toBe(0);
    expect(none.precision).toBeNull();
    expect(none.citation_accuracy).toBeNull();

    // Only dropped citations: citation accuracy 0, precision null.
    const dropped = aggregateRunMetrics([
      scored(scoreCase({ expectations: [], raw: [finding('src/x.ts', 1)], grounded: [] })),
    ]);
    expect(dropped.citation_accuracy).toBe(0);
    expect(dropped.precision).toBeNull();
    expect(dropped.invalid_citations).toBe(1);
  });

  it('a run where every case errored has no metrics values and counts all as errored', () => {
    const m = aggregateRunMetrics([errored, errored]);
    expect(m.cases_errored).toBe(2);
    expect(m.cases_scored).toBe(0);
    expect(m.recall).toBeNull();
    expect(m.precision).toBeNull();
    expect(m.citation_accuracy).toBeNull();
  });
});

describe('performance', () => {
  it('scores 100 cases × 50 findings in under 50 ms', () => {
    const cases = Array.from({ length: 100 }, (_, c) => {
      const expectations = [
        mustFind(`src/f${c}.ts`, 10, 14),
        mustFind(`src/f${c}.ts`, 40),
        mustNotFlag(`src/f${c}.ts`, 80, 82),
      ];
      const grounded = Array.from({ length: 50 }, (_, i) => finding(`src/f${c}.ts`, i * 2 + 1, i * 2 + 2));
      return { expectations, raw: grounded, grounded };
    });
    // Warm-up so the timing measures the scorer, not JIT compilation.
    aggregateRunMetrics(cases.slice(0, 5).map((c) => scored(scoreCase(c))));

    const t0 = performance.now();
    const metrics = aggregateRunMetrics(cases.map((c) => scored(scoreCase(c))));
    const elapsed = performance.now() - t0;

    expect(metrics.cases_scored).toBe(100);
    expect(elapsed).toBeLessThan(50);
  });
});
