import type {
  EvalCaseResultStatus,
  EvalClassifiedFinding,
  EvalExpectation,
  EvalExpectationOutcome,
  EvalRunMetrics,
  Finding,
} from '@devdigest/shared';

/**
 * Eval scoring (SPEC-05, Definitions + Scoring rule 1–6 + Run metrics).
 *
 * Pure and deterministic: no LLM, network, database or clock. The same inputs
 * always give deep-equal outputs (AC-31, AC-40). Only GROUNDED findings are
 * matched against expectations; raw findings the grounding gate dropped are
 * counted as invalid citations and never matched (AC-39, AC-41).
 */

/** The parts of a finding or expectation that the overlap rule reads. */
export interface EvalLineRef {
  file: string;
  start_line: number;
  end_line?: number;
}

/** Strip ONE leading `./`, `a/` or `b/`; nothing else (case-sensitive). */
export function normaliseEvalPath(path: string): string {
  for (const prefix of ['./', 'a/', 'b/']) {
    if (path.startsWith(prefix)) return path.slice(prefix.length);
  }
  return path;
}

/** Inclusive [lo, hi]; a missing end means one line, reversed bounds are swapped. */
function lineRange(ref: EvalLineRef): [number, number] {
  const end = ref.end_line ?? ref.start_line;
  return [Math.min(ref.start_line, end), Math.max(ref.start_line, end)];
}

/**
 * Finding `f` overlaps expectation `e` when the normalised paths are equal and
 * `max(f.start, e.start) ≤ min(f.end, e.end)` (inclusive ranges).
 */
export function overlaps(f: EvalLineRef, e: EvalLineRef): boolean {
  if (normaliseEvalPath(f.file) !== normaliseEvalPath(e.file)) return false;
  const [fLo, fHi] = lineRange(f);
  const [eLo, eHi] = lineRange(e);
  return Math.max(fLo, eLo) <= Math.min(fHi, eHi);
}

export interface ScoreCaseInput {
  /** The snapshot case's expectations, in stored order. */
  expectations: readonly EvalExpectation[];
  /** Every finding the agent produced, before the grounding gate. */
  raw: readonly Finding[];
  /** The findings that passed the grounding gate (a subset of `raw`). */
  grounded: readonly Finding[];
}

export interface CaseScore {
  pass: boolean;
  expectations: { expectation: EvalExpectation; outcome: EvalExpectationOutcome }[];
  /** Grounded findings in scoring order (file, start_line, end_line, title). */
  findings: EvalClassifiedFinding[];
  /** matched must_find / must_find; null when the case has no must_find. */
  recall: number | null;
  /** true_positive / grounded; null when there are no grounded findings. */
  precision: number | null;
  /** raw − grounded. */
  invalid_citations: number;
}

function compareFindings(a: Finding, b: Finding): number {
  if (a.file !== b.file) return a.file < b.file ? -1 : 1;
  const [aLo, aHi] = lineRange(a);
  const [bLo, bHi] = lineRange(b);
  if (aLo !== bLo) return aLo - bLo;
  if (aHi !== bHi) return aHi - bHi;
  if (a.title !== b.title) return a.title < b.title ? -1 : 1;
  return 0;
}

function ratio(num: number, den: number): number | null {
  return den === 0 ? null : num / den;
}

/** Score one case by the spec's Scoring rule 1–6. */
export function scoreCase(input: ScoreCaseInput): CaseScore {
  const { expectations } = input;
  const mustNotFlag = expectations.filter((e) => e.kind === 'must_not_flag');
  // Stable sort: equal keys keep their input order, so the result is deterministic.
  const ordered = [...input.grounded].sort(compareFindings);
  const classes = new Array<EvalClassifiedFinding['class'] | undefined>(ordered.length);

  // Rule 1: a grounded finding overlapping any must_not_flag is a hit.
  ordered.forEach((f, i) => {
    if (mustNotFlag.some((e) => overlaps(f, e))) classes[i] = 'must_not_flag_hit';
  });

  // Rule 2: one-to-one greedy assignment, expectations in stored order.
  const matched = new Array<boolean>(expectations.length).fill(false);
  expectations.forEach((e, ei) => {
    if (e.kind !== 'must_find') return;
    const fi = ordered.findIndex((f, i) => classes[i] === undefined && overlaps(f, e));
    if (fi >= 0) {
      classes[fi] = 'true_positive';
      matched[ei] = true;
    }
  });

  // Rules 3–4: duplicate of a matched must_find, otherwise unexpected.
  ordered.forEach((f, i) => {
    if (classes[i] !== undefined) return;
    const dup = expectations.some((e, ei) => matched[ei] && overlaps(f, e));
    classes[i] = dup ? 'duplicate' : 'unexpected';
  });

  const findings: EvalClassifiedFinding[] = ordered.map((f, i) => ({
    file: f.file,
    start_line: f.start_line,
    end_line: f.end_line,
    severity: f.severity,
    category: f.category,
    title: f.title,
    class: classes[i] ?? 'unexpected',
  }));

  const outcomes = expectations.map((expectation, ei) => {
    let outcome: EvalExpectationOutcome;
    if (expectation.kind === 'must_find') outcome = matched[ei] ? 'matched' : 'missed';
    else outcome = ordered.some((f) => overlaps(f, expectation)) ? 'violated' : 'clear';
    return { expectation, outcome };
  });

  const mustFindTotal = expectations.filter((e) => e.kind === 'must_find').length;
  const mustFindMatched = matched.filter(Boolean).length;
  const truePositives = findings.filter((f) => f.class === 'true_positive').length;
  const falsePositives = findings.length - truePositives; // Rule 5

  return {
    // Rule 6: every must_find matched AND no false positive.
    pass: mustFindMatched === mustFindTotal && falsePositives === 0,
    expectations: outcomes,
    findings,
    recall: ratio(mustFindMatched, mustFindTotal),
    precision: ratio(truePositives, findings.length),
    invalid_citations: Math.max(0, input.raw.length - input.grounded.length),
  };
}

/**
 * What `aggregateRunMetrics` reads from a stored case result. A scored result
 * carries its `CaseScore` fields; an `error` (or still `pending`) result only
 * needs its status.
 */
export interface AggregatableCaseResult {
  status: EvalCaseResultStatus | 'pending';
  pass: boolean | null;
  expectations: readonly { expectation: EvalExpectation; outcome: EvalExpectationOutcome }[];
  findings: readonly Pick<EvalClassifiedFinding, 'class'>[];
  invalid_citations: number;
}

/**
 * Run metrics, micro-averaged over scored cases only (spec *Run metrics*).
 * `error` cases are excluded from every metric and counted in `cases_errored`;
 * every 0/0 ratio is `null`.
 */
export function aggregateRunMetrics(results: readonly AggregatableCaseResult[]): EvalRunMetrics {
  let casesScored = 0;
  let casesPassed = 0;
  let casesErrored = 0;
  let mustFindTotal = 0;
  let mustFindMatched = 0;
  let truePositives = 0;
  let mustNotFlagHits = 0;
  let duplicates = 0;
  let unexpected = 0;
  let grounded = 0;
  let invalid = 0;

  for (const r of results) {
    if (r.status === 'error') {
      casesErrored += 1;
      continue;
    }
    if (r.status !== 'scored') continue;
    casesScored += 1;
    if (r.pass === true) casesPassed += 1;
    for (const { expectation, outcome } of r.expectations) {
      if (expectation.kind !== 'must_find') continue;
      mustFindTotal += 1;
      if (outcome === 'matched') mustFindMatched += 1;
    }
    for (const f of r.findings) {
      if (f.class === 'true_positive') truePositives += 1;
      else if (f.class === 'must_not_flag_hit') mustNotFlagHits += 1;
      else if (f.class === 'duplicate') duplicates += 1;
      else unexpected += 1;
    }
    grounded += r.findings.length;
    invalid += r.invalid_citations;
  }

  return {
    recall: ratio(mustFindMatched, mustFindTotal),
    precision: ratio(truePositives, grounded),
    citation_accuracy: ratio(grounded, grounded + invalid),
    invalid_citations: invalid,
    cases_total: results.length,
    cases_scored: casesScored,
    cases_passed: casesPassed,
    cases_errored: casesErrored,
    must_find_total: mustFindTotal,
    must_find_matched: mustFindMatched,
    true_positives: truePositives,
    must_not_flag_hits: mustNotFlagHits,
    duplicates,
    unexpected,
  };
}
