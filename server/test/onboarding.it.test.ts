import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from 'vitest';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import {
  OnboardingState,
  OnboardingTour,
  type CompletionResult,
  type LLMProvider,
  type ModelInfo,
  type StructuredRequest,
  type StructuredResult,
} from '@devdigest/shared';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import * as t from '../src/db/schema.js';
import { MockEmbedder, MockGitClient, MockLLMProvider, MockSecretsProvider } from '../src/adapters/mocks.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

if (!hasDocker) {
  // eslint-disable-next-line no-console
  console.warn('[onboarding] Docker not available — skipping integration tests.');
}

/** Default model of the `onboarding` feature (FEATURE_MODELS registry). */
const PROVIDER = 'openrouter';
const MODEL = 'deepseek/deepseek-v4-flash';
const KEY_SENTINEL = 'sk-or-KEY-SENTINEL-123';
const PKG_SENTINEL = 'pkg-content-sentinel';

const DRAFT = {
  architecture: { prose: 'A small Fastify service.', diagram: 'flowchart LR\n  A --> B' },
  critical_paths: [{ path: 'src/app.ts', reason: 'Entry point.' }],
  run_steps: [],
  reading_path: [{ path: 'src/app.ts', reason: 'Start here.' }],
  first_tasks: [{ title: 'Add a test', description: 'Cover the db helper.', paths: ['src/db.ts'] }],
};

/** An LLM whose structured call waits for `release()` (server/INSIGHTS.md gated pattern). */
class GatedLLM implements LLMProvider {
  readonly id = 'openrouter' as const;
  calls: StructuredRequest<unknown>[] = [];
  private open!: () => void;
  private gate = new Promise<void>((r) => (this.open = r));
  private onStart!: () => void;
  readonly started = new Promise<void>((r) => (this.onStart = r));
  release() {
    this.open();
  }
  async listModels(): Promise<ModelInfo[]> {
    return [];
  }
  async complete(): Promise<CompletionResult> {
    throw new Error('not used');
  }
  async embed(): Promise<number[][]> {
    return [];
  }
  async completeStructured<T>(req: StructuredRequest<T>): Promise<StructuredResult<T>> {
    this.calls.push(req as StructuredRequest<unknown>);
    this.onStart();
    await this.gate;
    return { data: req.schema.parse(DRAFT), model: req.model, tokensIn: 10, tokensOut: 5, costUsd: null, raw: '{}', attempts: 1 };
  }
}

function structuredCalls(llm: LLMProvider): StructuredRequest<unknown>[] {
  if (llm instanceof GatedLLM) return llm.calls;
  return (llm as MockLLMProvider).calls
    .filter((c) => c.method === 'completeStructured')
    .map((c) => c.req as StructuredRequest<unknown>);
}

const goodLlm = (draft: unknown = DRAFT) =>
  new MockLLMProvider('openai', { structuredBySchema: { OnboardingDraft: draft } });
/** Output that fails the draft schema: same path as invalid JSON from the model (AC-23). */
const badLlm = () => new MockLLMProvider('openai', { structuredBySchema: { OnboardingDraft: { architecture: 'nope' } } });

/**
 * SPEC-03 onboarding tour, DB-backed, through the routes: GET skeleton/stored
 * tour, POST generate with one mocked LLM call, single flight, failures, the
 * log line, clone states, the 500 ms GET budget and coverage recount caching.
 */
d('onboarding (Testcontainers pg)', () => {
  let pg: PgFixture;
  let workspaceId: string;
  let otherWorkspaceId: string;
  let base: string;
  const apps: FastifyInstance[] = [];

  beforeAll(async () => {
    pg = await startPg();
    await seed(pg.handle.db);
    const [ws] = await pg.handle.db.select().from(t.workspaces);
    workspaceId = ws!.id;
    const [other] = await pg.handle.db.insert(t.workspaces).values({ name: 'someone-else' }).returning();
    otherWorkspaceId = other!.id;
    base = await mkdtemp(join(tmpdir(), 'dd-onboarding-'));
  });
  afterAll(async () => {
    await pg?.stop();
    if (base) await rm(base, { recursive: true, force: true });
  });
  afterEach(async () => {
    vi.restoreAllMocks();
    while (apps.length > 0) await apps.pop()!.close();
  });

  async function makeApp(llm: LLMProvider, opts: { repoIntel?: boolean } = {}) {
    const app = await buildApp({
      config: loadConfig({
        ...process.env,
        NODE_ENV: 'test',
        LOG_LEVEL: 'silent',
        REPO_INTEL_ENABLED: opts.repoIntel === false ? 'false' : 'true',
      } as NodeJS.ProcessEnv),
      db: pg.handle.db,
      overrides: {
        // No real keys (server/INSIGHTS.md); the sentinel proves a key never reaches the log.
        secrets: new MockSecretsProvider({ OPENROUTER_API_KEY: KEY_SENTINEL }),
        embedder: new MockEmbedder(),
        git: new MockGitClient({ head: 'feedbeef' }),
        llm: { openrouter: llm },
      },
    });
    apps.push(app);
    return app;
  }

  /** Spy on the app logger; returns the `onboarding generated` lines. */
  function captureLog(app: FastifyInstance) {
    const spy = vi.spyOn(app.log, 'info');
    return () =>
      spy.mock.calls
        .filter((c) => c[1] === 'onboarding generated')
        .map((c) => c[0] as unknown as Record<string, unknown>);
  }

  async function makeClone(name: string, files: Record<string, string>) {
    const dir = join(base, name);
    for (const [rel, text] of Object.entries(files)) {
      await mkdir(join(dir, rel, '..'), { recursive: true });
      await writeFile(join(dir, rel), text);
    }
    return dir;
  }

  const CLONE_FILES = {
    'package.json': JSON.stringify({
      name: PKG_SENTINEL,
      packageManager: 'pnpm@9.0.0',
      scripts: { dev: 'tsx src/app.ts' },
      dependencies: { fastify: '5.0.0' },
    }),
    'src/app.ts': "import { db } from './db';\n",
    'src/db.ts': "import { util } from './util';\n",
    'src/util.ts': 'export const util = 1;\n',
  };

  async function makeRepo(
    name: string,
    opts: {
      clonePath?: string | null;
      ws?: string;
      index?: { sha?: string; status?: 'full' | 'partial'; filesIndexed?: number; stats?: Record<string, unknown> } | null;
      ranked?: string[];
      edges?: Array<[string, string]>;
    } = {},
  ) {
    const [repo] = await pg.handle.db
      .insert(t.repos)
      .values({
        workspaceId: opts.ws ?? workspaceId,
        owner: 'acme',
        name,
        fullName: `acme/${name}`,
        clonePath: opts.clonePath === undefined ? null : opts.clonePath,
      })
      .returning();
    const id = repo!.id;
    if (opts.index !== null) {
      const ix = opts.index ?? {};
      await pg.handle.db.insert(t.repoIndexState).values({
        repoId: id,
        lastIndexedSha: ix.sha ?? 'sha-a',
        indexerVersion: 1,
        status: ix.status ?? 'full',
        filesIndexed: ix.filesIndexed ?? 3,
        stats: ix.stats ?? { totalCandidates: 3, bounded: 0, skippedTooLarge: 0 },
      });
    }
    const ranked = opts.ranked ?? ['src/app.ts', 'src/db.ts', 'src/util.ts'];
    for (let i = 0; i < ranked.length; i += 1000) {
      await pg.handle.db.insert(t.fileRank).values(
        ranked.slice(i, i + 1000).map((filePath, j) => ({
          repoId: id,
          filePath,
          pagerank: 1 - (i + j) / (ranked.length + 1),
          hotness: 0,
          rank: 1 - (i + j) / (ranked.length + 1),
          percentile: 99,
        })),
      );
    }
    const edges = opts.edges ?? [
      ['src/db.ts', 'src/app.ts'],
      ['src/util.ts', 'src/app.ts'],
      ['src/util.ts', 'src/db.ts'],
    ];
    for (let i = 0; i < edges.length; i += 1000) {
      await pg.handle.db
        .insert(t.fileEdges)
        .values(edges.slice(i, i + 1000).map(([fromFile, toFile]) => ({ repoId: id, fromFile, toFile })));
    }
    return id;
  }

  async function storedRows(repoId: string) {
    return pg.handle.db.select().from(t.onboarding).where(eq(t.onboarding.repoId, repoId));
  }

  // ------------------------------------------------------------ reading (AC-12, AC-13, AC-14)

  it('AC-12 / AC-13: GET returns the live skeleton with status, coverage and no LLM call', async () => {
    const llm = goodLlm();
    const app = await makeApp(llm);
    const clone = await makeClone('read', CLONE_FILES);
    const id = await makeRepo('read', { clonePath: clone });

    const res = await app.inject({ method: 'GET', url: `/repos/${id}/onboarding` });
    expect(res.statusCode).toBe(200);
    const body = OnboardingState.parse(res.json());
    expect(body.clone).toBe('ready');
    expect(body.stored).toBe(false);
    expect(body.current_indexed_commit).toBe('sha-a');
    expect(body.tour.status).toBe('skeleton');
    expect(body.tour.generated_at).toBeNull();
    expect(body.tour.coverage).toEqual({ indexed_files: 3, js_ts_files: 3, bounded: 0, index_status: 'full' });
    expect(body.tour.sections.critical_paths).toEqual([
      { path: 'src/app.ts', importers: 2, reason: null },
      { path: 'src/db.ts', importers: 1, reason: null },
      { path: 'src/util.ts', importers: 0, reason: null },
    ]);
    expect(body.tour.sections.run_steps[0]!.command).toMatch(/^pnpm install/);
    expect(structuredCalls(llm)).toHaveLength(0);
    expect(await storedRows(id)).toHaveLength(0);
  });

  it("AC-14: another workspace's repo → 404 on GET and POST, with no tour data", async () => {
    const llm = goodLlm();
    const app = await makeApp(llm);
    const clone = await makeClone('foreign', CLONE_FILES);
    const id = await makeRepo('foreign', { clonePath: clone, ws: otherWorkspaceId });

    for (const url of [`/repos/${id}/onboarding`, `/repos/${randomUUID()}/onboarding`]) {
      const res = await app.inject({ method: 'GET', url });
      expect(res.statusCode).toBe(404);
      expect(res.json()).not.toHaveProperty('tour');
    }
    const post = await app.inject({ method: 'POST', url: `/repos/${id}/onboarding/generate` });
    expect(post.statusCode).toBe(404);
    expect(JSON.stringify(post.json())).not.toContain('sections');
    expect(structuredCalls(llm)).toHaveLength(0);
  });

  // ------------------------------------------------------------ generating (AC-15, AC-17, AC-20, AC-25, AC-26, AC-28)

  it('AC-15 / AC-17 / AC-20 / AC-25 / AC-26 / AC-28: one LLM call, one stored row at the indexed SHA, one clean log line', async () => {
    const llm = goodLlm();
    const app = await makeApp(llm);
    const generatedLines = captureLog(app);
    const clone = await makeClone('gen', CLONE_FILES);
    const id = await makeRepo('gen', { clonePath: clone });

    const res = await app.inject({ method: 'POST', url: `/repos/${id}/onboarding/generate` });
    expect(res.statusCode).toBe(200);
    const body = OnboardingState.parse(res.json());
    expect(body.stored).toBe(true);
    expect(body.tour.status).toBe('complete');
    expect(body.tour.indexed_commit).toBe('sha-a');
    expect(body.tour.generated_at).not.toBeNull();
    expect(body.tour.sections.critical_paths[0]!.reason).toBe('Entry point.');

    // AC-17: exactly one structured call, no retries, on the onboarding feature model.
    const calls = structuredCalls(llm);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.model).toBe(MODEL);
    expect(calls[0]!.maxRetries).toBe(0);

    // AC-15: one row, carrying the indexed commit.
    const rows = await storedRows(id);
    expect(rows).toHaveLength(1);
    expect((rows[0]!.json as { indexed_commit: string }).indexed_commit).toBe('sha-a');

    // GET now serves the stored tour (AC-12).
    const got = OnboardingState.parse((await app.inject({ method: 'GET', url: `/repos/${id}/onboarding` })).json());
    expect(got.stored).toBe(true);
    expect(got.tour).toEqual(body.tour);

    // AC-25 / AC-26: one line, every field, llmCalls equal to the calls made.
    const lines = generatedLines();
    expect(lines).toHaveLength(1);
    expect(lines[0]).toEqual({
      repoId: id,
      provider: PROVIDER,
      model: MODEL,
      llmCalls: 1,
      tokensIn: 100,
      tokensOut: 50,
      costUsd: 0.001,
      durationMs: expect.any(Number),
      tourStatus: 'complete',
      droppedItems: expect.any(Number),
    });

    // AC-28: no prompt text, file content or API key in the line.
    const logged = JSON.stringify(lines);
    const system = calls[0]!.messages[0]!.content;
    const user = calls[0]!.messages[1]!.content;
    expect(logged).not.toContain(system.slice(0, 40));
    expect(logged).not.toContain(user.slice(0, 40));
    expect(logged).not.toContain(PKG_SENTINEL);
    expect(logged).not.toContain(KEY_SENTINEL);

    // AC-20: a later successful generation replaces the stored tour (still one row).
    const app2 = await makeApp(goodLlm({ ...DRAFT, architecture: { prose: 'Rewritten prose.', diagram: null } }));
    expect((await app2.inject({ method: 'POST', url: `/repos/${id}/onboarding/generate` })).statusCode).toBe(200);
    const after = await storedRows(id);
    expect(after).toHaveLength(1);
    expect((after[0]!.json as OnboardingTour).sections.architecture.prose).toBe('Rewritten prose.');
  });

  it('AC-21: a second POST while one runs gets the same result with one LLM call', async () => {
    const llm = new GatedLLM();
    const app = await makeApp(llm);
    const generatedLines = captureLog(app);
    const clone = await makeClone('flight', CLONE_FILES);
    const id = await makeRepo('flight', { clonePath: clone });

    const first = app.inject({ method: 'POST', url: `/repos/${id}/onboarding/generate` });
    await llm.started;
    const second = app.inject({ method: 'POST', url: `/repos/${id}/onboarding/generate` });
    // Let the second request reach the service before the model answers.
    await new Promise((r) => setTimeout(r, 50));
    llm.release();
    const [a, b] = await Promise.all([first, second]);
    expect(a.statusCode).toBe(200);
    expect(b.statusCode).toBe(200);
    expect(b.json()).toEqual(a.json());
    expect(llm.calls).toHaveLength(1);
    expect(await storedRows(id)).toHaveLength(1);
    // R5: one line per generation, not per caller; costUsd null stays null (AC-27).
    expect(generatedLines()).toHaveLength(1);
    expect(generatedLines()[0]!.costUsd).toBeNull();
  });

  it('AC-23 / R16: model failure → 502 naming provider and model, stored tour unchanged, details.tour unavailable', async () => {
    const clone = await makeClone('fail', CLONE_FILES);
    const id = await makeRepo('fail', { clonePath: clone });
    const okApp = await makeApp(goodLlm());
    expect((await okApp.inject({ method: 'POST', url: `/repos/${id}/onboarding/generate` })).statusCode).toBe(200);
    const [before] = await storedRows(id);

    const llm = badLlm();
    const app = await makeApp(llm);
    const generatedLines = captureLog(app);
    const res = await app.inject({ method: 'POST', url: `/repos/${id}/onboarding/generate` });
    expect(res.statusCode).toBe(502);
    const { error } = res.json() as { error: { code: string; message: string; details: { tour: unknown } } };
    expect(error.message).toContain(PROVIDER);
    expect(error.message).toContain(MODEL);
    expect(error.message).toContain('Settings → Feature Models');
    const tour = OnboardingTour.parse(error.details.tour);
    expect(tour.status).toBe('unavailable');
    expect(tour.sections.critical_paths.map((p) => p.path)).toEqual(['src/app.ts', 'src/db.ts', 'src/util.ts']);

    const [after] = await storedRows(id);
    expect(after!.json).toEqual(before!.json);
    expect(after!.generatedAt.getTime()).toBe(before!.generatedAt.getTime());
    // One call (no retry), one log line.
    expect(structuredCalls(llm)).toHaveLength(1);
    expect(generatedLines()).toHaveLength(1);
    expect(generatedLines()[0]).toMatchObject({ llmCalls: 1, tourStatus: 'unavailable', costUsd: null });
  });

  it('AC-33: repo-intel disabled → the tour is partial with the reason index_disabled', async () => {
    const app = await makeApp(goodLlm(), { repoIntel: false });
    const clone = await makeClone('noindex', CLONE_FILES);
    const id = await makeRepo('noindex', { clonePath: clone });

    const get = OnboardingState.parse((await app.inject({ method: 'GET', url: `/repos/${id}/onboarding` })).json());
    expect(get.tour.reasons).toContain('index_disabled');
    expect(get.tour.status).not.toBe('complete');

    const res = await app.inject({ method: 'POST', url: `/repos/${id}/onboarding/generate` });
    expect(res.statusCode).toBe(200);
    const body = OnboardingState.parse(res.json());
    expect(body.tour.status).toBe('partial');
    expect(body.tour.reasons).toContain('index_disabled');
  });

  it('AC-43: no clone → 409 clone_missing and no LLM call', async () => {
    const llm = goodLlm();
    const app = await makeApp(llm);
    const noPath = await makeRepo('noclone', { clonePath: null });
    const gone = await makeRepo('goneclone', { clonePath: join(base, 'does-not-exist') });
    for (const id of [noPath, gone]) {
      const res = await app.inject({ method: 'POST', url: `/repos/${id}/onboarding/generate` });
      expect(res.statusCode).toBe(409);
      expect(res.json().error.code).toBe('clone_missing');
    }
    expect(structuredCalls(llm)).toHaveLength(0);
  });

  it('R12: clone state is cloning with a queued/running clone job, missing without one, ready with a clone', async () => {
    const app = await makeApp(goodLlm());
    const stateOf = async (id: string) =>
      OnboardingState.parse((await app.inject({ method: 'GET', url: `/repos/${id}/onboarding` })).json()).clone;

    const queued = await makeRepo('cl-queued', { clonePath: null });
    const running = await makeRepo('cl-running', { clonePath: null });
    const done = await makeRepo('cl-done', { clonePath: null });
    const none = await makeRepo('cl-none', { clonePath: null });
    await pg.handle.db.insert(t.jobs).values([
      { workspaceId, kind: 'clone', payload: { repoId: queued }, status: 'queued' },
      { workspaceId, kind: 'clone', payload: { repoId: running }, status: 'running' },
      { workspaceId, kind: 'clone', payload: { repoId: done }, status: 'done' },
      // Another kind for `none`, and a clone job for a different repo: neither counts.
      { workspaceId, kind: 'refresh', payload: { repoId: none }, status: 'queued' },
      { workspaceId, kind: 'clone', payload: { repoId: randomUUID() }, status: 'queued' },
    ]);

    expect(await stateOf(queued)).toBe('cloning');
    expect(await stateOf(running)).toBe('cloning');
    expect(await stateOf(done)).toBe('missing');
    expect(await stateOf(none)).toBe('missing');
    const ready = await makeRepo('cl-ready', { clonePath: await makeClone('cl-ready', CLONE_FILES) });
    expect(await stateOf(ready)).toBe('ready');
  });

  it('AC-69: GET and a re-index never generate a tour', async () => {
    const llm = goodLlm();
    const app = await makeApp(llm);
    const clone = await makeClone('noauto', CLONE_FILES);
    const id = await makeRepo('noauto', { clonePath: clone });

    await app.inject({ method: 'GET', url: `/repos/${id}/onboarding` });
    const resync = await app.inject({ method: 'POST', url: `/repos/${id}/resync` });
    expect(resync.statusCode).toBe(202);
    await app.container.jobs.onIdle();
    await app.inject({ method: 'GET', url: `/repos/${id}/onboarding` });

    expect(structuredCalls(llm)).toHaveLength(0);
    expect(await storedRows(id)).toHaveLength(0);
  });

  it('NFR-1: GET answers within 500 ms with 5,000 ranked files', async () => {
    const app = await makeApp(goodLlm());
    const ranked = Array.from({ length: 5000 }, (_, i) => `src/m${String(Math.floor(i / 100)).padStart(2, '0')}/f${i}.ts`);
    const edges = ranked.slice(1).map((p, i) => [p, ranked[i % 50]!] as [string, string]);
    const clone = await makeClone('big', { 'package.json': CLONE_FILES['package.json'] });
    const id = await makeRepo('big', {
      clonePath: clone,
      ranked,
      edges,
      index: { filesIndexed: 5000, stats: { totalCandidates: 5000, bounded: 0, skippedTooLarge: 0 } },
    });

    await app.inject({ method: 'GET', url: `/repos/${id}/onboarding` }); // warm-up
    const started = performance.now();
    const res = await app.inject({ method: 'GET', url: `/repos/${id}/onboarding` });
    const elapsed = performance.now() - started;
    expect(res.statusCode).toBe(200);
    expect(elapsed).toBeLessThan(500);
    const body = OnboardingState.parse(res.json());
    expect(body.tour.sections.critical_paths).toHaveLength(8);
    expect(body.tour.sections.reading_path).toHaveLength(10);
  });

  it('R4: without walk counts GET never walks the clone; generate recounts once and caches by SHA', async () => {
    const app = await makeApp(goodLlm());
    const clone = await makeClone('recount', CLONE_FILES);
    // Incremental-style stats: no totalCandidates / bounded.
    const id = await makeRepo('recount', { clonePath: clone, index: { sha: 'sha-1', stats: { durationMs: 12 } } });
    const get = async () =>
      OnboardingState.parse((await app.inject({ method: 'GET', url: `/repos/${id}/onboarding` })).json()).tour.coverage;
    const generate = async () => {
      const res = await app.inject({ method: 'POST', url: `/repos/${id}/onboarding/generate` });
      expect(res.statusCode).toBe(200);
      return OnboardingState.parse(res.json()).tour.coverage;
    };

    expect((await get()).js_ts_files).toBeNull();
    expect((await generate()).js_ts_files).toBe(3);

    // A new file appears on disk; at the same SHA the cached count is reused (no new walk).
    await writeFile(join(clone, 'src/extra.ts'), 'export {};\n');
    await pg.handle.db.delete(t.onboarding).where(eq(t.onboarding.repoId, id));
    expect((await get()).js_ts_files).toBe(3);
    expect((await generate()).js_ts_files).toBe(3);

    // A new indexed SHA invalidates the cache: generate walks again.
    await pg.handle.db.update(t.repoIndexState).set({ lastIndexedSha: 'sha-2' }).where(eq(t.repoIndexState.repoId, id));
    expect((await generate()).js_ts_files).toBe(4);
  });
});
