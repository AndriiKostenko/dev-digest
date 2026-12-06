import { describe, expect, it } from 'vitest';
import { BlastRadius } from '@devdigest/shared';
import { blastSummary, buildBlastRadius, type BlastFacadeResult } from '../src/modules/blast/domain.js';

const caller = (file: string, symbol: string, viaSymbol: string, line: number, rank = 0) => ({
  file,
  symbol,
  viaSymbol,
  line,
  rank,
});

const base = (over: Partial<BlastFacadeResult> = {}): BlastFacadeResult => ({
  changedSymbols: [],
  callers: [],
  impactedEndpoints: [],
  ...over,
});

describe('buildBlastRadius', () => {
  it('keeps changed symbols in facade order and groups callers by viaSymbol in symbol order', () => {
    const out = buildBlastRadius(
      base({
        changedSymbols: [
          { file: 'src/a.ts', name: 'alpha', kind: 'function' },
          { file: 'src/b.ts', name: 'beta', kind: 'class' },
        ],
        callers: [
          caller('src/x.ts', 'useBeta', 'beta', 10, 0.9),
          caller('src/y.ts', 'useAlpha', 'alpha', 4, 0.8),
          caller('src/z.ts', 'useBeta2', 'beta', 7, 0.5),
        ],
        factsByFile: {},
      }),
      'full',
    );
    expect(out.changed_symbols).toEqual([
      { name: 'alpha', file: 'src/a.ts', kind: 'function' },
      { name: 'beta', file: 'src/b.ts', kind: 'class' },
    ]);
    expect(out.downstream.map((d) => d.symbol)).toEqual(['alpha', 'beta']);
    expect(out.downstream[1]!.callers).toEqual([
      { name: 'useBeta', file: 'src/x.ts', line: 10 },
      { name: 'useBeta2', file: 'src/z.ts', line: 7 },
    ]);
    expect(BlastRadius.parse(out)).toEqual(out);
  });

  it('puts callers whose viaSymbol is not a changed symbol last, in first-seen order', () => {
    const out = buildBlastRadius(
      base({
        changedSymbols: [{ file: 'src/a.ts', name: 'alpha', kind: 'function' }],
        callers: [
          caller('src/1.ts', 'c1', 'orphanB', 1),
          caller('src/2.ts', 'c2', 'orphanA', 2),
          caller('src/3.ts', 'c3', 'alpha', 3),
        ],
      }),
      null,
    );
    expect(out.downstream.map((d) => d.symbol)).toEqual(['alpha', 'orphanB', 'orphanA']);
  });

  it('omits changed symbols without callers from downstream', () => {
    const out = buildBlastRadius(
      base({
        changedSymbols: [
          { file: 'src/a.ts', name: 'alpha', kind: 'function' },
          { file: 'src/b.ts', name: 'beta', kind: 'function' },
        ],
        callers: [caller('src/x.ts', 'useBeta', 'beta', 1)],
      }),
      'full',
    );
    expect(out.downstream.map((d) => d.symbol)).toEqual(['beta']);
  });

  it('attributes endpoints and crons from the group caller files, sorted and unique', () => {
    const out = buildBlastRadius(
      base({
        changedSymbols: [
          { file: 'src/a.ts', name: 'alpha', kind: 'function' },
          { file: 'src/b.ts', name: 'beta', kind: 'function' },
        ],
        callers: [
          caller('src/routes.ts', 'r1', 'alpha', 1),
          caller('src/routes.ts', 'r2', 'alpha', 9),
          caller('src/jobs.ts', 'j1', 'alpha', 3),
          caller('src/other.ts', 'o1', 'beta', 5),
        ],
        impactedEndpoints: ['GET /a', 'POST /b'],
        factsByFile: {
          'src/routes.ts': { endpoints: ['POST /b', 'GET /a'], crons: [] },
          'src/jobs.ts': { endpoints: ['GET /a'], crons: ['nightly', 'hourly'] },
          'src/other.ts': { endpoints: [], crons: ['nightly'] },
        },
      }),
      'full',
    );
    expect(out.downstream[0]).toMatchObject({
      symbol: 'alpha',
      endpoints_affected: ['GET /a', 'POST /b'],
      crons_affected: ['hourly', 'nightly'],
    });
    expect(out.downstream[1]).toMatchObject({ symbol: 'beta', endpoints_affected: [], crons_affected: ['nightly'] });
    expect(out.summary).toBe('2 symbols · 4 callers · 2 endpoints · 2 crons');
  });

  it('ripgrep fallback (no factsByFile): no endpoints attributed despite impactedEndpoints', () => {
    const out = buildBlastRadius(
      base({
        changedSymbols: [{ file: 'src/a.ts', name: 'alpha', kind: 'function' }],
        callers: [caller('src/routes.ts', 'r1', 'alpha', 1)],
        impactedEndpoints: ['GET /a'],
        degraded: true,
        reason: 'no_data',
      }),
      null,
    );
    expect(out.downstream[0]).toMatchObject({ endpoints_affected: [], crons_affected: [] });
    expect(out.summary).toBe('1 symbol · 1 caller · 0 endpoints · 0 crons');
    expect(out).toMatchObject({ degraded: true, degraded_reason: 'no_data' });
  });

  it('keeps the facade reason when degraded, even if the index is partial', () => {
    const out = buildBlastRadius(base({ degraded: true, reason: 'repo_too_large' }), 'partial');
    expect(out).toMatchObject({ degraded: true, degraded_reason: 'repo_too_large' });
  });

  it('marks a non-degraded result over a partial index as index_partial', () => {
    const out = buildBlastRadius(base({ degraded: false }), 'partial');
    expect(out).toMatchObject({ degraded: true, degraded_reason: 'index_partial' });
  });

  it('a full index with a non-degraded result is not degraded', () => {
    const out = buildBlastRadius(base({ degraded: false }), 'full');
    expect(out).toMatchObject({ degraded: false, degraded_reason: null });
  });

  it('empty input gives an empty, non-degraded map', () => {
    expect(buildBlastRadius(base(), 'full')).toEqual({
      changed_symbols: [],
      downstream: [],
      summary: '0 symbols · 0 callers · 0 endpoints · 0 crons',
      degraded: false,
      degraded_reason: null,
    });
  });
});

describe('blastSummary', () => {
  it('uses the singular at 1 and the plural otherwise', () => {
    expect(blastSummary({ symbols: 1, callers: 1, endpoints: 1, crons: 1 })).toBe(
      '1 symbol · 1 caller · 1 endpoint · 1 cron',
    );
    expect(blastSummary({ symbols: 2, callers: 14, endpoints: 3, crons: 1 })).toBe(
      '2 symbols · 14 callers · 3 endpoints · 1 cron',
    );
  });
});
