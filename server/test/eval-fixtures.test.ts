import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { EvalCaseInput } from '@devdigest/shared';
import { buildLineIndex, normaliseEvalPath } from '@devdigest/reviewer-core';
import { parseUnifiedDiff } from '../src/adapters/git/diff-parser.js';
import { EVAL_FIXTURES } from '../src/db/seed-eval-cases.js';
import { validateCaseInput } from '../src/modules/eval/domain.js';

/** V10 (AC-62…AC-64): the curated fixture set for the seeded Security Reviewer. */

/** Secret patterns from AC-64 (GitHub push protection and common scanners). */
const SECRET_PATTERNS: RegExp[] = [
  /sk_live_[0-9a-zA-Z]{20,}/,
  /sk_test_[0-9a-zA-Z]{20,}/,
  /rk_live_/,
  /AKIA[0-9A-Z]{16}/,
  /gh[pousr]_[A-Za-z0-9]{36,}/,
  /xox[bpsa]-/,
  /-----BEGIN .*PRIVATE KEY-----/,
  /AIza[0-9A-Za-z_-]{35}/,
];

const here = dirname(fileURLToPath(import.meta.url));

describe('eval fixtures (V10)', () => {
  it('AC-62: at least 8 cases: ≥ 5 must_find, ≥ 2 must_not_flag, ≥ 1 expect-clean; unique names', () => {
    expect(EVAL_FIXTURES.length).toBeGreaterThanOrEqual(8);
    const has = (kind: string) => EVAL_FIXTURES.filter((c) => c.expectations.some((e) => e.kind === kind)).length;
    expect(has('must_find')).toBeGreaterThanOrEqual(5);
    expect(has('must_not_flag')).toBeGreaterThanOrEqual(2);
    expect(EVAL_FIXTURES.filter((c) => c.expectations.length === 0).length).toBeGreaterThanOrEqual(1);
    expect(new Set(EVAL_FIXTURES.map((c) => c.name)).size).toBe(EVAL_FIXTURES.length);
  });

  it('every fixture parses with the contract, is a one-file diff and passes case validation', () => {
    for (const c of EVAL_FIXTURES) {
      expect(EvalCaseInput.safeParse(c).success, c.name).toBe(true);
      const diff = parseUnifiedDiff(c.input_diff);
      expect(diff.files, c.name).toHaveLength(1);
      expect(() => validateCaseInput(c, diff), c.name).not.toThrow();
    }
  });

  it('AC-63: every must_find intersects a hunk of its own diff', () => {
    for (const c of EVAL_FIXTURES) {
      const index = buildLineIndex(parseUnifiedDiff(c.input_diff));
      for (const e of c.expectations.filter((x) => x.kind === 'must_find')) {
        const lines = [...index.entries()].find(([p]) => normaliseEvalPath(p) === normaliseEvalPath(e.file))?.[1];
        expect(lines, `${c.name}: ${e.file}`).toBeDefined();
        const end = e.end_line ?? e.start_line;
        const hit = [...lines!].some((n) => n >= e.start_line && n <= end);
        expect(hit, `${c.name}: ${e.file}:${e.start_line}-${end}`).toBe(true);
      }
    }
  });

  it('AC-64: no fixture text (nor the fixture source file) matches a secret pattern', () => {
    const texts = [
      JSON.stringify(EVAL_FIXTURES),
      readFileSync(resolve(here, '../src/db/seed-eval-cases.ts'), 'utf8'),
    ];
    for (const text of texts) {
      for (const re of SECRET_PATTERNS) expect(re.test(text), String(re)).toBe(false);
    }
    // The "leaked key" case still carries a key-shaped value, with a non-matching prefix.
    expect(JSON.stringify(EVAL_FIXTURES)).toMatch(/demo_live_[0-9a-zA-Z]{20,}/);
  });
});
