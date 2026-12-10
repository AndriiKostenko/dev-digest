import { describe, expect, it } from 'vitest';
import { BlastService } from '../src/modules/blast/service.js';
import type { BlastIndex, BlastRepository } from '../src/modules/blast/ports.js';
import type { BlastFacadeResult } from '../src/modules/blast/domain.js';

/** In-memory PR `pr1` (repo `repo1`) in workspace `ws1`; records which queries ran. */
class FakeBlastRepository implements BlastRepository {
  calls: string[] = [];
  constructor(private readonly paths: string[]) {}
  async findPull(workspaceId: string, prId: string) {
    this.calls.push('findPull');
    return workspaceId === 'ws1' && prId === 'pr1' ? { id: 'pr1', repoId: 'repo1' } : null;
  }
  async listFilePaths() {
    this.calls.push('listFilePaths');
    return this.paths;
  }
}

class FakeBlastIndex implements BlastIndex {
  blastCalls: { repoId: string; files: string[] }[] = [];
  stateCalls: string[] = [];
  constructor(
    private readonly result: BlastFacadeResult,
    private readonly status = 'full',
  ) {}
  async getBlastRadius(repoId: string, files: string[]) {
    this.blastCalls.push({ repoId, files });
    return this.result;
  }
  async getIndexState(repoId: string) {
    this.stateCalls.push(repoId);
    return { status: this.status };
  }
}

const result = (over: Partial<BlastFacadeResult> = {}): BlastFacadeResult => ({
  changedSymbols: [{ file: 'src/a.ts', name: 'alpha', kind: 'function' }],
  callers: [{ file: 'src/x.ts', symbol: 'useAlpha', viaSymbol: 'alpha', line: 3, rank: 1 }],
  impactedEndpoints: [],
  factsByFile: { 'src/x.ts': { endpoints: ['GET /x'], crons: [] } },
  degraded: false,
  ...over,
});

describe('BlastService', () => {
  it('404s for a PR outside the workspace and never calls the facade', async () => {
    const repo = new FakeBlastRepository([]);
    const index = new FakeBlastIndex(result());
    await expect(new BlastService({ repo, index }).get('ws2', 'pr1')).rejects.toMatchObject({
      statusCode: 404,
      code: 'not_found',
    });
    expect(repo.calls).toEqual(['findPull']);
    expect(index.blastCalls).toEqual([]);
  });

  it('calls the facade once with the repo id and the PR file paths', async () => {
    const repo = new FakeBlastRepository(['src/a.ts', 'README.md']);
    const index = new FakeBlastIndex(result());
    const out = await new BlastService({ repo, index }).get('ws1', 'pr1');
    expect(index.blastCalls).toEqual([{ repoId: 'repo1', files: ['src/a.ts', 'README.md'] }]);
    expect(index.stateCalls).toEqual(['repo1']);
    expect(out).toEqual({
      changed_symbols: [{ name: 'alpha', file: 'src/a.ts', kind: 'function' }],
      downstream: [
        {
          symbol: 'alpha',
          callers: [{ name: 'useAlpha', file: 'src/x.ts', line: 3 }],
          endpoints_affected: ['GET /x'],
          crons_affected: [],
        },
      ],
      summary: '1 symbol · 1 caller · 1 endpoint · 0 crons',
      degraded: false,
      degraded_reason: null,
    });
  });

  it('skips the index state when the facade result is already degraded', async () => {
    const index = new FakeBlastIndex(result({ degraded: true, reason: 'no_data', factsByFile: undefined }), 'partial');
    const out = await new BlastService({ repo: new FakeBlastRepository(['src/a.ts']), index }).get('ws1', 'pr1');
    expect(index.stateCalls).toEqual([]);
    expect(out).toMatchObject({ degraded: true, degraded_reason: 'no_data' });
  });

  it('marks a non-degraded result over a partial index as index_partial', async () => {
    const index = new FakeBlastIndex(result(), 'partial');
    const out = await new BlastService({ repo: new FakeBlastRepository(['src/a.ts']), index }).get('ws1', 'pr1');
    expect(out).toMatchObject({ degraded: true, degraded_reason: 'index_partial' });
  });
});
