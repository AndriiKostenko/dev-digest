import { describe, it, expect } from 'vitest';
import { buildBriefPrompt, fitBriefFacts, type BriefFileInput, type BriefPromptInput } from '../src/index.js';

/** Characters as "tokens": deterministic and easy to reason about. */
const count = (s: string) => s.length;

function file(path: string, role: BriefFileInput['role'], size: number): BriefFileInput {
  return { path, additions: size, deletions: 0, role, hunkHeaders: [`@@ -1 +1,${size} @@`], findingLines: [] };
}

function input(over: Partial<BriefPromptInput> = {}): BriefPromptInput {
  return {
    title: 'Add rate limiting',
    description: 'D'.repeat(400),
    files: [
      file('src/core.ts', 'core', 50),
      file('src/small-core.ts', 'core', 1),
      file('README.md', 'docs', 5),
      file('test/a.test.ts', 'tests', 9),
      file('package-lock.json', 'boilerplate', 900),
    ],
    intent: {
      summary: 'Rate-limit the public API.',
      inScope: ['limiter middleware '.repeat(10)],
      outOfScope: ['auth '.repeat(10)],
      sources: [{ kind: 'description', ref: 'PR body '.repeat(10), status: 'fetched' }],
    },
    linkedIssues: [],
    blast: {
      summary: '1 symbol, 3 callers',
      symbols: [{ name: 'limit', file: 'src/core.ts', kind: 'function' }],
      callers: [1, 2, 3].map((i) => ({ symbol: 'limit', name: `h${i}`, file: `src/caller${i}.ts`, line: i })),
      endpoints: [],
      crons: [],
      degradedReason: null,
    },
    specs: [
      { path: 'docs/a.md', text: 'A'.repeat(300) },
      { path: 'docs/b.md', text: 'B'.repeat(300) },
      { path: 'docs/c.md', text: 'C'.repeat(300) },
    ],
    ...over,
  };
}

const size = (i: BriefPromptInput) => count(buildBriefPrompt(i).facts);

describe('fitBriefFacts (D5, AC-33)', () => {
  it('cuts nothing when the facts fit', () => {
    const src = input();
    const res = fitBriefFacts(src, count, 100_000);
    expect(res.cuts).toEqual({});
    expect(res.input.specs).toEqual(src.specs);
    expect(res.totalTokens).toBe(size(src));
  });

  it('drops whole spec documents from the end, then clips the next one', () => {
    const src = input();
    const full = size(src);
    // Room for doc a whole plus ~100 chars of doc b.
    const budget = full - 300 - 200 - 40;
    const res = fitBriefFacts(src, count, budget);
    expect(res.input.specs.map((d) => d.path)).toEqual(['docs/a.md', 'docs/b.md']);
    expect(res.input.specs[0]!.text).toBe('A'.repeat(300));
    expect(res.input.specs[1]!.text.endsWith('…')).toBe(true);
    expect(res.input.specs[1]!.text.length).toBeLessThan(300);
    expect(res.cuts).toEqual({ specs: '1 of 3 document(s) dropped; docs/b.md clipped' });
    expect(res.totalTokens).toBeLessThanOrEqual(budget);
    // The source is not mutated.
    expect(src.specs).toHaveLength(3);
  });

  it('cuts intent sources, then scopes, only after all specs are gone', () => {
    const src = input();
    const noSpecs = size({ ...src, specs: [] });
    const noSources = size({ ...src, specs: [], intent: { ...src.intent!, sources: [] } });
    const res = fitBriefFacts(src, count, noSources);
    expect(res.input.specs).toEqual([]);
    expect(res.input.intent!.sources).toEqual([]);
    expect(res.input.intent!.inScope).toEqual(src.intent!.inScope);
    expect(res.cuts.intent).toBe('source list cut');
    expect(noSources).toBeLessThan(noSpecs);

    const tighter = fitBriefFacts(src, count, noSources - 10);
    expect(tighter.input.intent!.inScope).toEqual([]);
    expect(tighter.input.intent!.outOfScope).toEqual([]);
    expect(tighter.input.intent!.summary).toBe('Rate-limit the public API.');
    expect(tighter.cuts.intent).toBe('source list and scope lists cut');
  });

  it('then clips the description', () => {
    const src = input();
    const afterIntent = size({ ...src, specs: [], intent: { ...src.intent!, sources: [], inScope: [], outOfScope: [] } });
    const res = fitBriefFacts(src, count, afterIntent - 100);
    expect(res.input.description!.endsWith('…')).toBe(true);
    expect(res.cuts.description).toMatch(/^clipped to \d+ of 400 characters$/);
    expect(res.input.blast!.callers).toHaveLength(3);
    expect(res.cuts.blast).toBeUndefined();
  });

  it('then drops blast callers from the end, keeping symbols and the caller count', () => {
    const src = input();
    const base = { ...src, specs: [], description: null, intent: { ...src.intent!, sources: [], inScope: [], outOfScope: [] } };
    const twoCallers = size({ ...base, blast: { ...src.blast!, callers: src.blast!.callers.slice(0, 2), totalCallers: 3 } });
    const res = fitBriefFacts(src, count, twoCallers);
    expect(res.input.blast!.callers.map((c) => c.name)).toEqual(['h1', 'h2']);
    expect(res.input.blast!.symbols).toHaveLength(1);
    expect(res.input.blast!.summary).toBe('1 symbol, 3 callers');
    expect(res.cuts.blast).toBe('1 of 3 caller(s) cut');
    expect(buildBriefPrompt(res.input).facts).toContain('Callers (2 of 3 shown):');
    expect(res.cuts.description).toBe('dropped');
  });

  it('finally cuts files by role (boilerplate, docs, tests, wiring, core), smallest first, keeping order and count', () => {
    const src = input({ files: [...input().files.slice(0, 4), { ...file('package-lock.json', 'boilerplate', 900), findingLines: [3] }] });
    const res = fitBriefFacts(src, count, 1);
    // Nothing fits: every cuttable part is gone, never-cut parts stay.
    expect(res.input.files).toEqual([]);
    expect(res.input.title).toBe('Add rate limiting');
    expect(res.input.intent!.summary).toBe('Rate-limit the public API.');
    expect(res.input.blast!.summary).toBe('1 symbol, 3 callers');
    expect(res.cuts.files).toBe('5 of 5 file(s) not listed');
    expect(res.cuts.smart_diff).toBe('roles and finding lines of unlisted files cut');
    expect(buildBriefPrompt(res.input).facts).toContain('## Changed files (5 file(s)');

    // Budget that fits all but the boilerplate and docs files.
    const base = fitBriefFacts(src, count, 1).input;
    const keep3 = size({ ...base, files: [src.files[0]!, src.files[1]!, src.files[3]!] });
    const partial = fitBriefFacts(src, count, keep3);
    expect(partial.input.files.map((f) => f.path)).toEqual(['src/core.ts', 'src/small-core.ts', 'test/a.test.ts']);
    expect(partial.cuts.files).toBe('2 of 5 file(s) not listed');

    // One more file out: the test file (tests before core).
    const keep2 = size({ ...base, files: [src.files[0]!, src.files[1]!] });
    const tighter = fitBriefFacts(src, count, keep2);
    expect(tighter.input.files.map((f) => f.path)).toEqual(['src/core.ts', 'src/small-core.ts']);

    // Within core, the smallest goes first.
    const keep1 = size({ ...base, files: [src.files[0]!] });
    expect(fitBriefFacts(src, count, keep1).input.files.map((f) => f.path)).toEqual(['src/core.ts']);
  });

  it('returns per-kind token counts of the final sections (X7)', () => {
    const res = fitBriefFacts(input(), count, 100_000);
    const sections = buildBriefPrompt(res.input).sections;
    const specs = sections.find((s) => s.kind === 'specs')!;
    expect(res.tokens.specs).toBe(specs.text.length);
    expect(res.tokens.files).toBeGreaterThan(0);
    expect(res.tokens.linked_issue).toBeUndefined();
    expect(Object.keys(res.tokens)).not.toContain('title');
  });
});
