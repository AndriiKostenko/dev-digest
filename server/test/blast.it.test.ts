import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { randomUUID } from 'node:crypto';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import * as t from '../src/db/schema.js';
import { MockGitClient, MockGitHubClient, MockSecretsProvider } from '../src/adapters/mocks.js';
import { BlastResponse } from '@devdigest/shared';
import type { BlastResult, IndexStatus, RepoIntel } from '../src/modules/repo-intel/types.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

if (!hasDocker) {
  // eslint-disable-next-line no-console
  console.warn('[blast] Docker not available — skipping integration tests.');
}

const FILES = [
  { path: 'src/helpers.ts', additions: 10, deletions: 2 },
  { path: 'README.md', additions: 1, deletions: 0 },
];

/** Fake facade: records calls, returns a fixed persistent-path result. Only the two blast reads are used. */
class FakeRepoIntel {
  blastCalls: { repoId: string; files: string[] }[] = [];
  status: IndexStatus = 'full';
  async getBlastRadius(repoId: string, files: string[]): Promise<BlastResult> {
    this.blastCalls.push({ repoId, files: [...files] });
    return {
      changedSymbols: [{ file: 'src/helpers.ts', name: 'formatCost', kind: 'function' }],
      callers: [
        { file: 'src/routes.ts', symbol: 'getCost', viaSymbol: 'formatCost', line: 12, rank: 0.9 },
        { file: 'src/jobs.ts', symbol: 'nightly', viaSymbol: 'formatCost', line: 4, rank: 0.5 },
      ],
      impactedEndpoints: ['GET /cost'],
      factsByFile: {
        'src/routes.ts': { endpoints: ['GET /cost'], crons: [] },
        'src/jobs.ts': { endpoints: [], crons: ['0 0 * * *'] },
      },
      degraded: false,
    };
  }
  async getIndexState(repoId: string) {
    return {
      repoId,
      status: this.status,
      filesIndexed: 2,
      filesSkipped: 0,
      durationMs: 1,
      lastIndexedSha: 'abc',
      indexerVersion: 1,
      updatedAt: new Date(),
    };
  }
}

/** M4 Blast Radius, DB-backed: GET /pulls/:id/blast reads `pr_files` and maps the facade result. */
d('blast radius (Testcontainers pg)', () => {
  let pg: PgFixture;
  let prId: string;
  let repoId: string;

  beforeAll(async () => {
    pg = await startPg();
    await seed(pg.handle.db);
    const db = pg.handle.db;
    const [ws] = await db.select().from(t.workspaces);
    const workspaceId = ws!.id;

    const [repo] = await db
      .insert(t.repos)
      .values({ workspaceId, owner: 'acme', name: 'blast', fullName: 'acme/blast' })
      .returning();
    repoId = repo!.id;
    const [pr] = await db
      .insert(t.pullRequests)
      .values({
        workspaceId,
        repoId,
        number: 701,
        title: 'Blast PR',
        author: 'dev',
        branch: 'feat/blast',
        base: 'main',
        headSha: 'abc',
        filesCount: FILES.length,
        status: 'needs_review',
      })
      .returning();
    prId = pr!.id;
    await db.insert(t.prFiles).values(FILES.map((f) => ({ prId, ...f })));
  });
  afterAll(async () => {
    await pg?.stop();
  });

  function makeApp(repoIntel: FakeRepoIntel) {
    return buildApp({
      config: loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv),
      db: pg.handle.db,
      overrides: {
        // No real keys: nothing here may reach a model or GitHub with a developer's stored keys.
        secrets: new MockSecretsProvider({}),
        git: new MockGitClient(),
        github: new MockGitHubClient({ pulls: [] }),
        // The route reads only getBlastRadius + getIndexState.
        repoIntel: repoIntel as unknown as RepoIntel,
      },
    });
  }

  it('returns the mapped blast radius for the PR files', async () => {
    const fake = new FakeRepoIntel();
    const app = await makeApp(fake);
    const res = await app.inject({ method: 'GET', url: `/pulls/${prId}/blast` });
    expect(res.statusCode).toBe(200);
    const body = BlastResponse.parse(res.json());

    expect(fake.blastCalls).toHaveLength(1);
    expect(fake.blastCalls[0]!.repoId).toBe(repoId);
    expect([...fake.blastCalls[0]!.files].sort()).toEqual(['README.md', 'src/helpers.ts']);

    expect(body).toEqual({
      changed_symbols: [{ name: 'formatCost', file: 'src/helpers.ts', kind: 'function' }],
      downstream: [
        {
          symbol: 'formatCost',
          callers: [
            { name: 'getCost', file: 'src/routes.ts', line: 12 },
            { name: 'nightly', file: 'src/jobs.ts', line: 4 },
          ],
          endpoints_affected: ['GET /cost'],
          crons_affected: ['0 0 * * *'],
        },
      ],
      summary: '1 symbol · 2 callers · 1 endpoint · 1 cron',
      degraded: false,
      degraded_reason: null,
    });
    await app.close();
  });

  it('marks a partial index as index_partial', async () => {
    const fake = new FakeRepoIntel();
    fake.status = 'partial';
    const app = await makeApp(fake);
    const res = await app.inject({ method: 'GET', url: `/pulls/${prId}/blast` });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ degraded: true, degraded_reason: 'index_partial' });
    await app.close();
  });

  it('404s for an unknown PR without calling the facade', async () => {
    const fake = new FakeRepoIntel();
    const app = await makeApp(fake);
    const missing = await app.inject({ method: 'GET', url: `/pulls/${randomUUID()}/blast` });
    expect(missing.statusCode).toBe(404);
    expect(fake.blastCalls).toEqual([]);
    await app.close();
  });
});
