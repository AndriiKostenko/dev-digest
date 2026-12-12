import { describe, it, expect, vi, afterEach } from 'vitest';
import { RepoIntelService } from '../src/modules/repo-intel/service.js';
import type { RepoBasics } from '../src/modules/repo-intel/repository.js';
import type { IndexState } from '../src/modules/repo-intel/types.js';

// getIndexCoverage may recount the clone with walkClone (SPEC-03 A3/R4): stub it so no test walks a disk.
const walk = vi.hoisted(() => ({ walkClone: vi.fn() }));
vi.mock('../src/modules/repo-intel/pipeline/walk.js', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  walkClone: walk.walkClone,
}));

/**
 * T1.4 — Facade degraded contract (acceptance #10).
 *
 * When `repoIntelEnabled=false` (opt-out; the default is now ON), every facade
 * method MUST return a safe degraded value WITHOUT throwing. Consumers (run-executor,
 * blast, hooks) downgrade to their pre-T1.3 behavior on these returns; if any
 * method threw or returned malformed shape, every consumer would crash.
 *
 * No Postgres, no clone. The service's `repo` (RepoIntelRepository) is patched
 * to return null/[] so we exercise the degraded paths cleanly.
 */

function buildDegradedService(opts: {
  flag: boolean;
  basics?: RepoBasics | null;
  indexStateRow?: IndexState | null;
}): RepoIntelService {
  const container = {
    config: { repoIntelEnabled: opts.flag },
    db: {} as never,
    // codeIndex is reached by getBlastRadius; we stub minimal behaviour.
    codeIndex: {
      symbols: async () => [],
      references: async () => [],
    } as never,
  } as never;
  const svc = new RepoIntelService(container);
  (svc as unknown as { repo: Record<string, unknown> }).repo = {
    getRepoBasics: async () => opts.basics ?? null,
    tryGetIndexState: async () => opts.indexStateRow ?? null,
    getCachedSymbols: async () => [],
    getCachedSymbolsForFiles: async () => [],
    getCachedReferencesTo: async () => [],
  };
  return svc;
}

describe('RepoIntel facade — degraded contract (flag off)', () => {
  it('getUnresolvedReferences → [] when repoIntelEnabled=false', async () => {
    const svc = buildDegradedService({ flag: false });
    await expect(svc.getUnresolvedReferences('r1', ['a.ts'])).resolves.toEqual([]);
  });

  it('getCallerSignatures → [] when repoIntelEnabled=false', async () => {
    const svc = buildDegradedService({ flag: false });
    await expect(svc.getCallerSignatures('r1', ['a.ts'])).resolves.toEqual([]);
  });

  it('getBlastRadius → degraded-but-valid shape (never throws)', async () => {
    const svc = buildDegradedService({ flag: false, basics: null });
    const blast = await svc.getBlastRadius('r1', ['a.ts']);
    // Shape (every key present, arrays where arrays go) — consumers assume this.
    expect(Array.isArray(blast.changedSymbols)).toBe(true);
    expect(Array.isArray(blast.callers)).toBe(true);
    expect(Array.isArray(blast.impactedEndpoints)).toBe(true);
    expect(blast.degraded).toBe(true);
    // reason is one of the documented DegradedReason values
    expect(['flag_off', 'no_data', 'index_failed', 'index_partial', 'repo_too_large'])
      .toContain(blast.reason);
  });

  it('getIndexState → degraded row (never throws) when no row exists', async () => {
    const svc = buildDegradedService({ flag: false, indexStateRow: null });
    const state = await svc.getIndexState('r1');
    // Always-present fields the UI / dashboard rely on (client bind).
    expect(state.repoId).toBe('r1');
    expect(state.status).toBe('degraded');
    expect(state.filesIndexed).toBe(0);
    expect(state.filesSkipped).toBe(0);
    expect(state.lastIndexedSha).toBe(''); // empty string, not undefined — JSON-safe
    expect(state.indexerVersion).toBeGreaterThanOrEqual(1);
    expect(state.updatedAt instanceof Date).toBe(true);
    expect(state.degraded).toBe(true);
  });

  it('getRepoMap → degraded ({ text:"", tokens:0, cached:false, degraded:true })', async () => {
    const svc = buildDegradedService({ flag: false });
    const map = await svc.getRepoMap('r1');
    expect(map.text).toBe('');
    expect(map.tokens).toBe(0);
    expect(map.cached).toBe(false);
    expect(map.degraded).toBe(true);
  });

  it('getFileRank / getSymbolsInFiles / getConventionSamples / getTopFilesByRank / getCriticalPaths → []', async () => {
    const svc = buildDegradedService({ flag: false });
    await expect(svc.getFileRank('r1', ['a.ts'])).resolves.toEqual([]);
    await expect(svc.getSymbolsInFiles('r1', ['a.ts'])).resolves.toEqual([]);
    await expect(svc.getConventionSamples('r1', 12)).resolves.toEqual([]);
    await expect(svc.getTopFilesByRank('r1', 7)).resolves.toEqual([]);
    await expect(svc.getCriticalPaths('r1')).resolves.toEqual([]);
  });

  it('indexRepo / refreshIndex → degraded T1 skeleton (never throws)', async () => {
    const svc = buildDegradedService({ flag: false });
    const a = await svc.indexRepo('r1');
    const b = await svc.refreshIndex('r1');
    expect(a.status).toBe('degraded');
    expect(b.status).toBe('degraded');
    expect(a.filesIndexed).toBe(0);
    expect(b.filesIndexed).toBe(0);
  });
});

describe('RepoIntel facade — degraded contract (flag on, but no data)', () => {
  it('getCallerSignatures with no clone → [] (graceful degrade, no throw)', async () => {
    const svc = buildDegradedService({ flag: true, basics: { id: 'r1', owner: 'a', name: 'b', clonePath: null } });
    await expect(svc.getCallerSignatures('r1', ['a.ts'])).resolves.toEqual([]);
  });

  it('getUnresolvedReferences with no clone → []', async () => {
    const svc = buildDegradedService({ flag: true, basics: { id: 'r1', owner: 'a', name: 'b', clonePath: null } });
    await expect(svc.getUnresolvedReferences('r1', ['a.ts'])).resolves.toEqual([]);
  });

  it('getCallerSignatures with empty changedFiles → []', async () => {
    const svc = buildDegradedService({ flag: true, basics: { id: 'r1', owner: 'a', name: 'b', clonePath: '/tmp' } });
    await expect(svc.getCallerSignatures('r1', [])).resolves.toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// SPEC-03 (onboarding): getIndexCoverage and getRankedFiles (D5, R4, R7, R11).
// ---------------------------------------------------------------------------

type Counts = { totalCandidates: number | null; bounded: number | null; skippedTooLarge: number | null };
const NO_COUNTS: Counts = { totalCandidates: null, bounded: null, skippedTooLarge: null };

function indexRow(over: Partial<IndexState> = {}): IndexState {
  return {
    repoId: 'r1',
    status: 'full',
    filesIndexed: 100,
    filesSkipped: 0,
    durationMs: 10,
    lastIndexedSha: 'sha-1',
    indexerVersion: 1,
    updatedAt: new Date(),
    ...over,
  };
}

function coverageService(opts: {
  flag?: boolean;
  row?: IndexState | null;
  counts?: Counts;
  clonePath?: string | null;
  ranked?: Array<{ path: string; rank: number }>;
  importers?: Array<{ path: string; importers: number }>;
}) {
  const state = { row: opts.row === undefined ? indexRow() : opts.row };
  const svc = new RepoIntelService({ config: { repoIntelEnabled: opts.flag ?? true }, db: {} } as never);
  (svc as unknown as { repo: Record<string, unknown> }).repo = {
    tryGetIndexState: async () => state.row,
    getIndexCounts: async () => opts.counts ?? NO_COUNTS,
    getRepoBasics: async () => ({ id: 'r1', owner: 'a', name: 'b', clonePath: opts.clonePath ?? '/clone' }),
    getRankedPaths: async () => opts.ranked ?? [],
    countImporters: async () => opts.importers ?? [],
  };
  return { svc, state };
}

function walkResult(totalCandidates: number, skippedTooLarge = 0, bounded = 0) {
  return { files: [], stats: { totalCandidates, skippedTooLarge, bounded } };
}

describe('RepoIntel facade — getIndexCoverage (SPEC-03)', () => {
  afterEach(() => {
    walk.walkClone.mockReset();
  });

  it('flag off → enabled:false, no counts, no walk', async () => {
    const { svc } = coverageService({ flag: false });
    const c = await svc.getIndexCoverage('r1', { recount: true });
    expect(c).toMatchObject({ enabled: false, status: null, lastIndexedSha: null, totalCandidates: null, bounded: null });
    expect(walk.walkClone).not.toHaveBeenCalled();
  });

  it('never indexed → status, SHA and counts are null', async () => {
    const { svc } = coverageService({ row: null });
    const c = await svc.getIndexCoverage('r1', { recount: true });
    expect(c).toMatchObject({ enabled: true, status: null, lastIndexedSha: null, filesIndexed: 0, totalCandidates: null, bounded: null });
  });

  it("R11: the synthetic '' SHA is reported as null", async () => {
    const { svc } = coverageService({ row: indexRow({ lastIndexedSha: '' }), counts: { totalCandidates: 100, bounded: 0, skippedTooLarge: 0 } });
    expect((await svc.getIndexCoverage('r1')).lastIndexedSha).toBeNull();
  });

  it('AC-31: stamped stats report bounded > 0 and Y', async () => {
    const { svc } = coverageService({
      row: indexRow({ filesIndexed: 5000 }),
      counts: { totalCandidates: 12450, bounded: 7450, skippedTooLarge: 0 },
    });
    const c = await svc.getIndexCoverage('r1');
    expect(c).toMatchObject({ status: 'full', filesIndexed: 5000, totalCandidates: 12450, bounded: 7450, lastIndexedSha: 'sha-1' });
    expect(walk.walkClone).not.toHaveBeenCalled();
  });

  it('R4: stats without counts and no recount → Y unknown, the clone is never walked', async () => {
    const { svc } = coverageService({});
    const c = await svc.getIndexCoverage('r1');
    expect(c.totalCandidates).toBeNull();
    expect(c.bounded).toBeNull();
    expect(c.filesIndexed).toBe(100);
    expect(walk.walkClone).not.toHaveBeenCalled();
  });

  it('R4: with recount the clone is walked once; later reads at the same SHA hit the cache', async () => {
    walk.walkClone.mockResolvedValue(walkResult(150));
    const { svc } = coverageService({ clonePath: '/clone/acme' });
    const first = await svc.getIndexCoverage('r1', { recount: true });
    expect(walk.walkClone).toHaveBeenCalledTimes(1);
    expect(walk.walkClone).toHaveBeenCalledWith('/clone/acme');
    expect(first.totalCandidates).toBe(150);
    // A GET (no recount) reuses the memo; another recount at the same SHA does not walk again.
    await expect(svc.getIndexCoverage('r1')).resolves.toMatchObject({ totalCandidates: 150 });
    await svc.getIndexCoverage('r1', { recount: true });
    expect(walk.walkClone).toHaveBeenCalledTimes(1);
  });

  it('R4: a new SHA invalidates the cache', async () => {
    walk.walkClone.mockResolvedValueOnce(walkResult(150)).mockResolvedValueOnce(walkResult(160));
    const { svc, state } = coverageService({});
    await svc.getIndexCoverage('r1', { recount: true });
    state.row = indexRow({ lastIndexedSha: 'sha-2' });
    await expect(svc.getIndexCoverage('r1')).resolves.toMatchObject({ totalCandidates: null });
    await expect(svc.getIndexCoverage('r1', { recount: true })).resolves.toMatchObject({ totalCandidates: 160 });
    expect(walk.walkClone).toHaveBeenCalledTimes(2);
  });

  it('R7: X is capped at Y (incremental passes over-count files_indexed)', async () => {
    const { svc } = coverageService({
      row: indexRow({ filesIndexed: 6200 }),
      counts: { totalCandidates: 5000, bounded: 0, skippedTooLarge: 0 },
    });
    const c = await svc.getIndexCoverage('r1');
    expect(c.filesIndexed).toBe(5000);
    expect(c.totalCandidates).toBe(5000);
  });

  it('R7: files skipped as too large are subtracted from Y', async () => {
    const { svc } = coverageService({
      row: indexRow({ filesIndexed: 90 }),
      counts: { totalCandidates: 100, bounded: 0, skippedTooLarge: 10 },
    });
    const c = await svc.getIndexCoverage('r1');
    expect(c.totalCandidates).toBe(90);
    expect(c.filesIndexed).toBe(90);
    expect(c.skippedTooLarge).toBe(10);
  });
});

describe('RepoIntel facade — getRankedFiles (SPEC-03)', () => {
  it('flag off → []', async () => {
    const { svc } = coverageService({ flag: false, ranked: [{ path: 'a.ts', rank: 1 }] });
    await expect(svc.getRankedFiles('r1')).resolves.toEqual([]);
  });

  it('rank DESC with importer counts (0 when none) and the junk flag', async () => {
    const { svc } = coverageService({
      ranked: [
        { path: 'src/b.ts', rank: 0.5 },
        { path: 'src/a.ts', rank: 0.9 },
        { path: 'src/__tests__/a.test.ts', rank: 0.7 },
      ],
      importers: [
        { path: 'src/a.ts', importers: 3 },
        { path: 'src/b.ts', importers: 1 },
      ],
    });
    await expect(svc.getRankedFiles('r1')).resolves.toEqual([
      { path: 'src/a.ts', rank: 0.9, importers: 3, excluded: false },
      { path: 'src/__tests__/a.test.ts', rank: 0.7, importers: 0, excluded: true },
      { path: 'src/b.ts', rank: 0.5, importers: 1, excluded: false },
    ]);
  });
});
