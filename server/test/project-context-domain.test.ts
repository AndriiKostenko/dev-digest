import { describe, it, expect } from 'vitest';
import { projectContextBlock, renderProjectContext } from '@devdigest/reviewer-core';
import {
  DEFAULT_CONTEXT_GLOBS,
  briefContextPaths,
  collectAttachedPaths,
  compileGlob,
  documentType,
  makeDocMatcher,
  projectContextFor,
  projectContextLogLine,
  selectWithinBudget,
  summarizeProjectContext,
  validateDocPath,
} from '../src/modules/project-context/domain.js';
import { AppError } from '../src/platform/errors.js';

/** Project Context domain rules (SPEC-01): globs, types, path rules, run collection and budget. */
describe('default globs (AC-2)', () => {
  const matches = makeDocMatcher(DEFAULT_CONTEXT_GLOBS);

  it.each([
    'docs/a.md',
    'specs/a.md',
    'insights/a.md',
    'server/docs/deep/nested/a.md',
    '.devdigest/specs/a.md',
    'docs/.hidden/a.md',
  ])('matches %s', (p) => {
    expect(matches(p)).toBe(true);
  });

  it.each(['.git/docs/x.md', 'repo/.git/specs/x.md', 'docs/a.txt', 'README.md', 'documentation/a.md', 'mydocs/a.md'])(
    'does not match %s',
    (p) => {
      expect(matches(p)).toBe(false);
    },
  );
});

describe('compileGlob', () => {
  it('handles *, ** and {a,b}', () => {
    expect(compileGlob('*.md').test('a.md')).toBe(true);
    expect(compileGlob('*.md').test('d/a.md')).toBe(false);
    expect(compileGlob('**/*.md').test('a.md')).toBe(true);
    expect(compileGlob('**/*.md').test('x/y/a.md')).toBe(true);
    expect(compileGlob('{a,b}/x.md').test('b/x.md')).toBe(true);
    expect(compileGlob('{a,b}/x.md').test('c/x.md')).toBe(false);
  });

  it('escapes regex characters in literals', () => {
    expect(compileGlob('a.b/*.md').test('aXb/z.md')).toBe(false);
    expect(compileGlob('a+b/*.md').test('a+b/z.md')).toBe(true);
  });
});

describe('documentType (AC-3)', () => {
  it('uses the matching folder closest to the file', () => {
    expect(documentType('docs/specs/a.md')).toBe('specs');
    expect(documentType('specs/docs/a.md')).toBe('docs');
    expect(documentType('insights/x/a.md')).toBe('insights');
    expect(documentType('.devdigest/specs/a.md')).toBe('specs');
  });

  it('falls back to docs when no folder names a type', () => {
    expect(documentType('notes/a.md')).toBe('docs');
  });
});

describe('validateDocPath (AC-9)', () => {
  it.each(['docs/a.md', '.devdigest/specs/a.md', 'docs/..a.md'])('accepts %s', (p) => {
    expect(() => validateDocPath(p)).not.toThrow();
  });

  it.each(['', '/etc/a.md', '\\a.md', 'C:/a.md', 'docs/../a.md', '../a.md', 'docs/a\0.md', 'docs/a.txt', 'docs/a.md.bak'])(
    'rejects %j with invalid_document_path (400)',
    (p) => {
      try {
        validateDocPath(p);
        expect.unreachable();
      } catch (e) {
        expect(e).toBeInstanceOf(AppError);
        expect((e as AppError).code).toBe('invalid_document_path');
        expect((e as AppError).statusCode).toBe(400);
      }
    },
  );
});

describe('collectAttachedPaths (AC-37, AC-38)', () => {
  it('puts agent paths first, then enabled skills in link order, dedup at first position', () => {
    const out = collectAttachedPaths(
      ['a.md', 'b.md'],
      [
        { enabled: true, paths: ['c.md', 'a.md'] },
        { enabled: false, paths: ['x.md'] },
        { enabled: true, paths: ['d.md', 'c.md'] },
      ],
    );
    expect(out).toEqual(['a.md', 'b.md', 'c.md', 'd.md']);
  });

  it('keeps a skill duplicate at the skill position when the agent does not attach it', () => {
    expect(collectAttachedPaths([], [{ enabled: true, paths: ['z.md', 'y.md', 'z.md'] }])).toEqual(['z.md', 'y.md']);
  });
});

describe('projectContextFor (AC-45)', () => {
  it('collects nothing for a CI run', () => {
    expect(projectContextFor('ci', ['a.md'], [{ enabled: true, paths: ['b.md'] }])).toEqual([]);
  });

  it('collects for a local run', () => {
    expect(projectContextFor('local', ['a.md'], [{ enabled: true, paths: ['b.md'] }])).toEqual(['a.md', 'b.md']);
  });
});

describe('selectWithinBudget (AC-41, AC-42)', () => {
  // 1 token per character keeps the arithmetic visible.
  const count = (s: string) => s.length;

  it('reads everything that fits and records missing paths', () => {
    const { docs, entries } = selectWithinBudget(
      [
        { path: 'a.md', text: 'aaa' },
        { path: 'gone.md', text: null },
        { path: 'b.md', text: 'bb' },
      ],
      count,
      10_000,
    );
    expect(docs.map((d) => d.path)).toEqual(['a.md', 'b.md']);
    expect(entries).toEqual([
      { path: 'a.md', tokens: 3, status: 'read' },
      { path: 'gone.md', tokens: 0, status: 'missing' },
      { path: 'b.md', tokens: 2, status: 'read' },
    ]);
  });

  it('cuts the first doc over the budget and every later doc, even ones that would fit', () => {
    const a = { path: 'a.md', text: 'a'.repeat(10) };
    const big = { path: 'big.md', text: 'b'.repeat(500) };
    const small = { path: 's.md', text: 's' };
    const heading = count('## Project context\n');
    const budget = heading + count(projectContextBlock(a)) + 50;
    const { docs, entries } = selectWithinBudget([a, big, small, { path: 'm.md', text: null }], count, budget);
    expect(docs).toEqual([a]);
    expect(entries.map((e) => e.status)).toEqual(['read', 'cut', 'cut', 'missing']);
    expect(entries[1]!.tokens).toBe(500);
  });

  it('never exceeds the budget for the rendered section (NFR-3)', () => {
    const docs = Array.from({ length: 20 }, (_, i) => ({ path: `d${i}.md`, text: 'x'.repeat(100 + i) }));
    const budget = 1_000;
    const sel = selectWithinBudget(docs, count, budget);
    expect(sel.docs.length).toBeGreaterThan(0);
    expect(count(renderProjectContext(sel.docs)!)).toBeLessThanOrEqual(budget);
  });

  it('cuts the first doc when it alone is over the budget', () => {
    const { docs, entries } = selectWithinBudget([{ path: 'a.md', text: 'x'.repeat(100) }], count, 50);
    expect(docs).toEqual([]);
    expect(entries[0]!.status).toBe('cut');
  });
});

describe('summary and log line (NFR-4)', () => {
  it('counts statuses and read tokens, and carries no text or paths', () => {
    const summary = summarizeProjectContext([
      { path: 'a.md', tokens: 5, status: 'read' },
      { path: 'b.md', tokens: 7, status: 'cut' },
      { path: 'c.md', tokens: 0, status: 'missing' },
      { path: 'd.md', tokens: 3, status: 'read' },
    ]);
    expect(summary).toEqual({ read: 2, missing: 1, cut: 1, tokens: 8 });
    const line = projectContextLogLine(summary);
    expect(line).toEqual({ call: 'project_context', read: 2, missing: 1, cut: 1, tokens: 8 });
    expect(JSON.stringify(line)).not.toContain('.md');
  });
});

describe('briefContextPaths (SPEC-04 AC-36)', () => {
  it('unions agents in order, each agent first then its enabled skills, deduplicated at first position', () => {
    const paths = briefContextPaths([
      {
        agentPaths: ['docs/a.md', 'docs/b.md'],
        skills: [
          { enabled: true, paths: ['docs/s1.md', 'docs/a.md'] },
          { enabled: false, paths: ['docs/off.md'] },
        ],
      },
      { agentPaths: [], skills: [] },
      { agentPaths: ['docs/b.md', 'docs/c.md'], skills: [{ enabled: true, paths: ['docs/s1.md', 'docs/d.md'] }] },
    ]);
    expect(paths).toEqual(['docs/a.md', 'docs/b.md', 'docs/s1.md', 'docs/c.md', 'docs/d.md']);
  });

  it('returns nothing for no agents or agents without attachments', () => {
    expect(briefContextPaths([])).toEqual([]);
    expect(briefContextPaths([{ agentPaths: [], skills: [{ enabled: false, paths: ['docs/x.md'] }] }])).toEqual([]);
  });
});
