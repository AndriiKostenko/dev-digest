import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { eq } from 'drizzle-orm';
import type { BriefGeneration, PrBrief, PrBriefResponse, StructuredRequest, StructuredResult } from '@devdigest/shared';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import * as t from '../src/db/schema.js';
import { defaultFeatureModel } from '../src/modules/settings/feature-models.js';
import {
  MockEmbedder,
  MockGitClient,
  MockGitHubClient,
  MockLLMProvider,
  MockSecretsProvider,
} from '../src/adapters/mocks.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

if (!hasDocker) {
  // eslint-disable-next-line no-console
  console.warn('[brief] Docker not available — skipping integration tests.');
}

const HEAD = 'b1b2c3d4';
const PATCH = '@@ -10,3 +10,4 @@ export const config = {\n   port: 3000,\n+  limit: 100,\n   redisUrl: x,';

const GENERATION: BriefGeneration = {
  summary: 'Adds a rate limit to the config.',
  risks: [
    { kind: 'config', title: 'Limit too low', explanation: 'May block clients.', severity: 'medium', file_refs: ['src/config.ts'] },
  ],
  review_focus: [
    { file: 'src/config.ts', line: 12, reason: 'The new limit value.' },
    { file: 'src/invented.ts', line: 1, reason: 'Not in the PR.' },
  ],
};

/** An LLM whose structured call always fails (AC-42). */
class FailingLLMProvider extends MockLLMProvider {
  override async completeStructured<T>(req: StructuredRequest<T>): Promise<StructuredResult<T>> {
    this.calls.push({ method: 'completeStructured', req });
    throw new Error('model returned invalid JSON after repair');
  }
}

/**
 * SPEC-04 brief routes, DB-backed: GET/POST /pulls/:id/brief with a mocked model.
 * Checks the cache read, persistence, workspace scoping, a corrupt stored row,
 * failure handling and the missing-intent input.
 */
d('brief (Testcontainers pg)', () => {
  let pg: PgFixture;
  let workspaceId: string;
  let seq = 0;

  beforeAll(async () => {
    pg = await startPg();
    await seed(pg.handle.db);
    const [ws] = await pg.handle.db.select().from(t.workspaces);
    workspaceId = ws!.id;
  });
  afterAll(async () => {
    await pg?.stop();
  });

  function makeApp(llm: MockLLMProvider = new MockLLMProvider('openai', { structuredBySchema: { BriefGeneration: GENERATION } })) {
    const app = buildApp({
      config: loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv),
      db: pg.handle.db,
      overrides: {
        // No real keys: only the injected mock can answer.
        secrets: new MockSecretsProvider({}),
        embedder: new MockEmbedder(),
        git: new MockGitClient(),
        github: new MockGitHubClient({}),
        llm: { openai: llm, openrouter: llm, anthropic: llm },
      },
    });
    return { app, llm };
  }

  async function makePr(ws = workspaceId) {
    const name = `brief-api-${seq++}`;
    const [repo] = await pg.handle.db
      .insert(t.repos)
      .values({ workspaceId: ws, owner: 'acme', name, fullName: `acme/${name}` })
      .returning();
    const [pr] = await pg.handle.db
      .insert(t.pullRequests)
      .values({
        workspaceId: ws,
        repoId: repo!.id,
        number: 900 + seq,
        title: 'Add rate limiting',
        author: 'marisa.koch',
        branch: 'feat/rl',
        base: 'main',
        headSha: HEAD,
        status: 'needs_review',
        body: 'Limit the public API.',
      })
      .returning();
    await pg.handle.db.insert(t.prFiles).values({ prId: pr!.id, path: 'src/config.ts', additions: 1, deletions: 0, patch: PATCH });
    return pr!;
  }

  const structuredCalls = (llm: MockLLMProvider) => llm.calls.filter((c) => c.method === 'completeStructured');

  it('AC-27, AC-30, AC-31, AC-34, AC-41: GET null → POST generates and stores → GET returns it', async () => {
    const { app, llm } = makeApp();
    const a = await app;
    const pr = await makePr();

    const empty = await a.inject({ method: 'GET', url: `/pulls/${pr.id}/brief` });
    expect(empty.statusCode).toBe(200);
    expect(empty.json()).toEqual({ brief: null, stale: false, current_head_sha: HEAD });
    expect(structuredCalls(llm)).toHaveLength(0);

    const post = await a.inject({ method: 'POST', url: `/pulls/${pr.id}/brief` });
    expect(post.statusCode).toBe(200);
    const body = post.json() as PrBriefResponse;
    expect(body.stale).toBe(false);
    expect(body.current_head_sha).toBe(HEAD);
    const def = defaultFeatureModel('risk_brief');
    expect(body.brief).toMatchObject({
      head_sha: HEAD,
      provider: def.provider,
      model: def.model,
      summary: GENERATION.summary,
      review_focus: [{ file: 'src/config.ts', line: 12, reason: 'The new limit value.' }],
      dropped: { risks: 0, review_focus: 1 },
    });
    expect(body.brief!.inputs.find((i) => i.kind === 'intent')).toMatchObject({
      status: 'missing',
      reason: 'not derived yet',
    });
    const calls = structuredCalls(llm);
    expect(calls).toHaveLength(1);
    expect((calls[0]!.req as StructuredRequest<unknown>)).toMatchObject({ model: def.model, maxRetries: 1 });

    const [row] = await pg.handle.db.select().from(t.prBrief).where(eq(t.prBrief.prId, pr.id));
    expect((row!.json as PrBrief).summary).toBe(GENERATION.summary);

    const again = await a.inject({ method: 'GET', url: `/pulls/${pr.id}/brief` });
    expect(again.json()).toEqual(body);
    expect(structuredCalls(llm)).toHaveLength(1);

    // New head → the stored brief is stale.
    await pg.handle.db.update(t.pullRequests).set({ headSha: 'newhead' }).where(eq(t.pullRequests.id, pr.id));
    const stale = (await a.inject({ method: 'GET', url: `/pulls/${pr.id}/brief` })).json() as PrBriefResponse;
    expect(stale).toMatchObject({ stale: true, current_head_sha: 'newhead' });
    await a.close();
  });

  it("AC-28: another workspace's PR → 404 on GET and POST, no model call", async () => {
    const { app, llm } = makeApp();
    const a = await app;
    const [other] = await pg.handle.db.insert(t.workspaces).values({ name: 'brief-other' }).returning();
    const pr = await makePr(other!.id);
    expect((await a.inject({ method: 'GET', url: `/pulls/${pr.id}/brief` })).statusCode).toBe(404);
    expect((await a.inject({ method: 'POST', url: `/pulls/${pr.id}/brief` })).statusCode).toBe(404);
    expect(structuredCalls(llm)).toHaveLength(0);
    await a.close();
  });

  it('AC-29: a stored row that does not parse → brief null', async () => {
    const { app } = makeApp();
    const a = await app;
    const pr = await makePr();
    await pg.handle.db.insert(t.prBrief).values({ prId: pr.id, json: { summary: 'old format', history: [] } });
    const res = await a.inject({ method: 'GET', url: `/pulls/${pr.id}/brief` });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ brief: null, stale: false, current_head_sha: HEAD });
    await a.close();
  });

  it('AC-42: a failing model → 502 with the AC text, the stored row unchanged', async () => {
    const ok = makeApp();
    const a = await ok.app;
    const pr = await makePr();
    const first = (await a.inject({ method: 'POST', url: `/pulls/${pr.id}/brief` })).json() as PrBriefResponse;
    await a.close();

    const failing = makeApp(new FailingLLMProvider('openai'));
    const b = await failing.app;
    const res = await b.inject({ method: 'POST', url: `/pulls/${pr.id}/brief` });
    expect(res.statusCode).toBe(502);
    const def = defaultFeatureModel('risk_brief');
    expect(JSON.stringify(res.json())).toContain(
      `The brief model (${def.provider}/${def.model}) did not return a valid answer. Try again or pick another model in Settings → Feature Models.`,
    );
    expect(structuredCalls(failing.llm)).toHaveLength(1);
    const [row] = await pg.handle.db.select().from(t.prBrief).where(eq(t.prBrief.prId, pr.id));
    expect(row!.json).toEqual(first.brief);
    await b.close();
  });
});
