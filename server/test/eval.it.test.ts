import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { and, count, eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import type { EvalCase, EvalCaseDraft, EvalCaseInput, EvalRunDetail, EvalRunSummary } from '@devdigest/shared';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import { EVAL_FIXTURES, EVAL_FIXTURE_AGENT_NAME } from '../src/db/seed-eval-cases.js';
import * as t from '../src/db/schema.js';
import { lockAgentDataset } from '../src/modules/eval/repository/lock.js';
import { MockEmbedder, MockGitClient, MockGitHubClient, MockSecretsProvider } from '../src/adapters/mocks.js';
import { ScriptedLLMProvider, finding, oneFileDiff, promptOf, review } from './helpers/eval-fakes.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

if (!hasDocker) {
  // eslint-disable-next-line no-console
  console.warn('[eval] Docker not available — skipping integration tests.');
}

const LINES = ['const a = 1;', 'const b = 2;', 'const c = 3;'];
const PATCH = '@@ -0,0 +1,3 @@\n+const a = 1;\n+const b = 2;\n+const c = 3;';

function caseInput(file: string, over: Partial<EvalCaseInput> = {}): EvalCaseInput {
  return {
    name: `case-${file}`,
    input_diff: oneFileDiff(file, LINES),
    input_meta: { pr_title: `Change ${file}` },
    expectations: [{ kind: 'must_find', file, start_line: 2, end_line: 2 }],
    notes: null,
    ...over,
  };
}

/** Reports line 2 of the file it reviews. */
function lineTwoLlm(): ScriptedLLMProvider {
  return new ScriptedLLMProvider((req) => {
    const file = /\+\+\+ b\/(\S+)/.exec(promptOf(req).user)?.[1] ?? '';
    return review([finding(file, 2)]);
  });
}

/**
 * SPEC-05 eval routes, DB-backed (S8): drafts, case CRUD with dataset versions,
 * runs over a frozen snapshot, 409/422 rules, the boot reaper, seed idempotence,
 * isolation from review tables and workspace scoping. The LLM is a scripted,
 * gateable mock; no real keys (MockSecretsProvider({})).
 */
d('eval (Testcontainers pg)', () => {
  let pg: PgFixture;
  let workspaceId: string;
  let securityAgentId: string;
  let seq = 0;
  const apps: FastifyInstance[] = [];

  beforeAll(async () => {
    pg = await startPg();
    await seed(pg.handle.db);
    const [ws] = await pg.handle.db.select().from(t.workspaces);
    workspaceId = ws!.id;
    const [agent] = await pg.handle.db
      .select()
      .from(t.agents)
      .where(and(eq(t.agents.workspaceId, workspaceId), eq(t.agents.name, EVAL_FIXTURE_AGENT_NAME)));
    securityAgentId = agent!.id;
  });
  afterAll(async () => {
    for (const a of apps) await a.close();
    await pg?.stop();
  });

  async function makeApp(llm: ScriptedLLMProvider = lineTwoLlm()) {
    const app = await buildApp({
      config: loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv),
      db: pg.handle.db,
      overrides: {
        secrets: new MockSecretsProvider({}),
        embedder: new MockEmbedder(),
        git: new MockGitClient(),
        github: new MockGitHubClient({}),
        llm: { openai: llm, openrouter: llm, anthropic: llm },
      },
    });
    apps.push(app);
    return app;
  }

  async function makeAgent(ws = workspaceId) {
    const [agent] = await pg.handle.db
      .insert(t.agents)
      .values({
        workspaceId: ws,
        name: `Eval agent ${seq++}`,
        provider: 'openrouter',
        model: 'deepseek/deepseek-v4-flash',
        systemPrompt: 'Review for security issues.',
      })
      .returning();
    return agent!;
  }

  async function datasetVersion(agentId: string): Promise<number> {
    const [row] = await pg.handle.db
      .select()
      .from(t.evalDatasetVersions)
      .where(eq(t.evalDatasetVersions.agentId, agentId));
    return row?.version ?? 0;
  }

  async function waitForRun(app: FastifyInstance, id: string): Promise<EvalRunDetail> {
    for (let i = 0; i < 200; i++) {
      const res = await app.inject({ method: 'GET', url: `/eval-runs/${id}` });
      const run = res.json() as EvalRunDetail;
      if (run.status !== 'running') return run;
      await new Promise((r) => setTimeout(r, 25));
    }
    throw new Error(`run ${id} still running`);
  }

  /** A PR with one file, a review (optionally without agent) and one finding. */
  async function makeFinding(opts: { agentId: string | null; accepted?: boolean }) {
    const db = pg.handle.db;
    const name = `eval-repo-${seq++}`;
    const [repo] = await db
      .insert(t.repos)
      .values({ workspaceId, owner: 'acme', name, fullName: `acme/${name}` })
      .returning();
    const [pr] = await db
      .insert(t.pullRequests)
      .values({
        workspaceId,
        repoId: repo!.id,
        number: 700 + seq,
        title: 'Add config',
        author: 'dev',
        branch: 'feat/x',
        base: 'main',
        headSha: 'abc123',
        status: 'needs_review',
        body: 'Adds a value.',
      })
      .returning();
    await db.insert(t.prFiles).values({ prId: pr!.id, path: 'src/config.ts', additions: 3, deletions: 0, patch: PATCH });
    const [rev] = await db
      .insert(t.reviews)
      .values({ workspaceId, prId: pr!.id, agentId: opts.agentId, kind: opts.agentId ? 'review' : 'summary' })
      .returning();
    const [f] = await db
      .insert(t.findings)
      .values({
        reviewId: rev!.id,
        file: 'src/config.ts',
        startLine: 2,
        endLine: 2,
        severity: 'WARNING',
        category: 'bug',
        title: 'Magic number in config',
        rationale: 'r',
        confidence: 0.8,
        acceptedAt: opts.accepted === false ? null : new Date(),
      })
      .returning();
    return f!;
  }

  async function reviewTableCounts() {
    const db = pg.handle.db;
    const [a] = await db.select({ n: count() }).from(t.agentRuns);
    const [r] = await db.select({ n: count() }).from(t.reviews);
    const [f] = await db.select({ n: count() }).from(t.findings);
    const [tr] = await db.select({ n: count() }).from(t.runTraces);
    return [a!.n, r!.n, f!.n, tr!.n];
  }

  it('AC-62: migrations apply; the seed holds the curated cases and re-seeding adds none', async () => {
    const app = await makeApp();
    const before = (await app.inject({ method: 'GET', url: `/agents/${securityAgentId}/eval-cases` })).json() as EvalCase[];
    expect(before.length).toBeGreaterThanOrEqual(8);
    expect(before.filter((c) => c.source === 'fixture').map((c) => c.name).sort()).toEqual(
      EVAL_FIXTURES.map((f) => f.name).sort(),
    );
    const version = await datasetVersion(securityAgentId);

    await seed(pg.handle.db);
    const after = (await app.inject({ method: 'GET', url: `/agents/${securityAgentId}/eval-cases` })).json() as EvalCase[];
    expect(after.map((c) => c.id).sort()).toEqual(before.map((c) => c.id).sort());
    expect(await datasetVersion(securityAgentId)).toBe(version);
  });

  it('AC-3, AC-7, AC-9: draft returns 200 and stores nothing; agent-less review → 422; duplicate source → 409', async () => {
    const app = await makeApp();
    const agent = await makeAgent();
    const f = await makeFinding({ agentId: agent.id });
    const [{ n: casesBefore }] = await pg.handle.db.select({ n: count() }).from(t.evalCases);

    const res = await app.inject({ method: 'POST', url: `/findings/${f.id}/eval-case-draft` });
    expect(res.statusCode).toBe(200);
    const draft = res.json() as EvalCaseDraft;
    expect(draft.agent_id).toBe(agent.id);
    expect(draft.case.expectations[0]).toMatchObject({ kind: 'must_find', file: 'src/config.ts', start_line: 2 });
    const [{ n: casesAfter }] = await pg.handle.db.select({ n: count() }).from(t.evalCases);
    expect(casesAfter).toBe(casesBefore);

    const created = await app.inject({ method: 'POST', url: `/agents/${agent.id}/eval-cases`, payload: draft.case });
    expect(created.statusCode).toBe(201);
    expect((created.json() as EvalCase).source).toBe('finding');
    const dup = await app.inject({ method: 'POST', url: `/agents/${agent.id}/eval-cases`, payload: draft.case });
    expect(dup.statusCode).toBe(409);
    const again = (await app.inject({ method: 'POST', url: `/findings/${f.id}/eval-case-draft` })).json() as EvalCaseDraft;
    expect(again.existing_case_id).toBe((created.json() as EvalCase).id);

    const orphan = await makeFinding({ agentId: null });
    const noAgent = await app.inject({ method: 'POST', url: `/findings/${orphan.id}/eval-case-draft` });
    expect(noAgent.statusCode).toBe(422);
    expect(noAgent.json().error.code).toBe('eval_draft_unavailable');

    const undecided = await makeFinding({ agentId: agent.id, accepted: false });
    expect((await app.inject({ method: 'POST', url: `/findings/${undecided.id}/eval-case-draft` })).statusCode).toBe(422);
  });

  it('AC-14: a must_find outside the hunks → 422; limits → 422', async () => {
    const app = await makeApp();
    const agent = await makeAgent();
    const outside = await app.inject({
      method: 'POST',
      url: `/agents/${agent.id}/eval-cases`,
      payload: caseInput('a.ts', { expectations: [{ kind: 'must_find', file: 'a.ts', start_line: 30 }] }),
    });
    expect(outside.statusCode).toBe(422);
    const tooLong = await app.inject({
      method: 'POST',
      url: `/agents/${agent.id}/eval-cases`,
      payload: caseInput('a.ts', { name: 'x'.repeat(81) }),
    });
    expect(tooLong.statusCode).toBe(422);
    expect(await datasetVersion(agent.id)).toBe(0);
  });

  it('AC-18, AC-24, AC-25, AC-26, AC-16, AC-65: a run stores config + dataset, results before status; delete keeps past results', async () => {
    const app = await makeApp();
    const agent = await makeAgent();
    const a = (await app.inject({ method: 'POST', url: `/agents/${agent.id}/eval-cases`, payload: caseInput('a.ts') })).json() as EvalCase;
    await app.inject({ method: 'POST', url: `/agents/${agent.id}/eval-cases`, payload: caseInput('b.ts') });
    const versionAtStart = await datasetVersion(agent.id);
    const countsBefore = await reviewTableCounts();

    const start = await app.inject({ method: 'POST', url: `/agents/${agent.id}/eval-runs` });
    expect(start.statusCode).toBe(202);
    const summary = start.json() as EvalRunSummary;
    expect(summary.status).toBe('running');
    expect(summary.dataset_version).toBe(versionAtStart);
    expect(summary.dataset_hash).toMatch(/^[0-9a-f]{64}$/);

    const run = await waitForRun(app, summary.id);
    expect(run.status).toBe('completed');
    expect(run.config).toMatchObject({ agent_id: agent.id, provider: 'openrouter', system_prompt: 'Review for security issues.' });
    expect(run.config.prompt_sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(run.progress).toEqual({ done: 2, total: 2 });
    expect(run.results).toHaveLength(2);
    expect(run.metrics).toMatchObject({ recall: 1, precision: 1, cases_passed: 2 });
    const pending = await pg.handle.db
      .select({ n: count() })
      .from(t.evalRunResults)
      .where(and(eq(t.evalRunResults.runId, summary.id), eq(t.evalRunResults.status, 'pending')));
    expect(pending[0]!.n).toBe(0);
    expect(await reviewTableCounts()).toEqual(countsBefore);

    const del = await app.inject({ method: 'DELETE', url: `/eval-cases/${a.id}` });
    expect(del.statusCode).toBe(204);
    expect(await datasetVersion(agent.id)).toBe(versionAtStart + 1);
    const past = await waitForRun(app, summary.id);
    expect(past.results).toHaveLength(2);
    expect(past.results[0]!.case_id).toBeNull();
    expect(past.results[0]!.case_name).toBe('case-a.ts');

    const history = (await app.inject({ method: 'GET', url: `/agents/${agent.id}/eval-runs?limit=5` })).json() as EvalRunSummary[];
    expect(history.map((r) => r.id)).toEqual([summary.id]);
    const dash = (await app.inject({ method: 'GET', url: '/evals/dashboard' })).json();
    expect(dash.agents.find((x: { agent_id: string }) => x.agent_id === agent.id).last_run.id).toBe(summary.id);
  });

  it('AC-20, AC-21, AC-30: zero cases → 422; a second start while one runs → 409 naming it; boot reaps it', async () => {
    const llm = lineTwoLlm();
    llm.hold('a.ts');
    const app = await makeApp(llm);
    const agent = await makeAgent();

    const empty = await app.inject({ method: 'POST', url: `/agents/${agent.id}/eval-runs` });
    expect(empty.statusCode).toBe(422);
    expect(empty.json().error.code).toBe('eval_no_cases');
    const [{ n: runs }] = await pg.handle.db.select({ n: count() }).from(t.evalRuns).where(eq(t.evalRuns.agentId, agent.id));
    expect(runs).toBe(0);

    await app.inject({ method: 'POST', url: `/agents/${agent.id}/eval-cases`, payload: caseInput('a.ts') });
    const first = (await app.inject({ method: 'POST', url: `/agents/${agent.id}/eval-runs` })).json() as EvalRunSummary;
    await llm.parked;
    const second = await app.inject({ method: 'POST', url: `/agents/${agent.id}/eval-runs` });
    expect(second.statusCode).toBe(409);
    expect(second.json().error.code).toBe('eval_run_active');
    expect(second.json().error.message).toContain(first.id);

    // A restart (a new app on the same DB) fails the orphaned run.
    const restarted = await makeApp();
    const reaped = (await restarted.inject({ method: 'GET', url: `/eval-runs/${first.id}` })).json() as EvalRunDetail;
    expect(reaped.status).toBe('failed');
    expect(reaped.error).toBe('interrupted by server restart');
    llm.release();
  });

  it("AC-18: a case write waits on the agent's dataset lock that a run start holds", async () => {
    const app = await makeApp();
    const agent = await makeAgent();
    const c = (await app.inject({ method: 'POST', url: `/agents/${agent.id}/eval-cases`, payload: caseInput('a.ts') })).json() as EvalCase;
    const versionBefore = await datasetVersion(agent.id);

    // Hold the lock the way startRunWithSnapshot does, between its case read and its version read.
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    let held!: () => void;
    const lockHeld = new Promise<void>((r) => (held = r));
    const holder = pg.handle.db.transaction(async (tx) => {
      await lockAgentDataset(tx, agent.id);
      held();
      await gate;
    });
    await lockHeld;

    let finished = false;
    const write = app
      .inject({ method: 'PUT', url: `/eval-cases/${c.id}`, payload: caseInput('a.ts', { name: 'renamed' }) })
      .then((res) => {
        finished = true;
        return res;
      });
    await new Promise((r) => setTimeout(r, 300));
    expect(finished).toBe(false);
    expect(await datasetVersion(agent.id)).toBe(versionBefore);

    release();
    await holder;
    expect((await write).statusCode).toBe(200);
    expect(await datasetVersion(agent.id)).toBe(versionBefore + 1);
  });

  it('AC-54: comparing runs of two different agents → 422', async () => {
    const app = await makeApp();
    const ids: string[] = [];
    for (let i = 0; i < 2; i++) {
      const agent = await makeAgent();
      await app.inject({ method: 'POST', url: `/agents/${agent.id}/eval-cases`, payload: caseInput('a.ts') });
      const run = (await app.inject({ method: 'POST', url: `/agents/${agent.id}/eval-runs` })).json() as EvalRunSummary;
      await waitForRun(app, run.id);
      ids.push(run.id);
    }
    const res = await app.inject({ method: 'GET', url: `/eval-runs/compare?base=${ids[0]}&head=${ids[1]}` });
    expect(res.statusCode).toBe(422);
  });

  it('deleting an agent deletes its eval cases and runs; other agents keep theirs', async () => {
    const app = await makeApp();
    const doomed = await makeAgent();
    const kept = await makeAgent();
    const gone = (await app.inject({ method: 'POST', url: `/agents/${doomed.id}/eval-cases`, payload: caseInput('a.ts') })).json() as EvalCase;
    const stays = (await app.inject({ method: 'POST', url: `/agents/${kept.id}/eval-cases`, payload: caseInput('a.ts') })).json() as EvalCase;
    const run = (await app.inject({ method: 'POST', url: `/agents/${doomed.id}/eval-runs` })).json() as EvalRunSummary;
    await waitForRun(app, run.id);

    expect((await app.inject({ method: 'DELETE', url: `/agents/${doomed.id}` })).statusCode).toBe(200);

    const [{ n: doomedCases }] = await pg.handle.db
      .select({ n: count() })
      .from(t.evalCases)
      .where(and(eq(t.evalCases.ownerKind, 'agent'), eq(t.evalCases.ownerId, doomed.id)));
    expect(doomedCases).toBe(0);
    expect((await app.inject({ method: 'GET', url: `/eval-cases/${gone.id}` })).statusCode).toBe(404);
    const [{ n: doomedRuns }] = await pg.handle.db.select({ n: count() }).from(t.evalRuns).where(eq(t.evalRuns.id, run.id));
    expect(doomedRuns).toBe(0);

    const keptRes = await app.inject({ method: 'GET', url: `/eval-cases/${stays.id}` });
    expect(keptRes.statusCode).toBe(200);
    const keptList = (await app.inject({ method: 'GET', url: `/agents/${kept.id}/eval-cases` })).json() as EvalCase[];
    expect(keptList.map((c) => c.id)).toEqual([stays.id]);
  });

  it("another workspace's agent, case and run → 404", async () => {
    const app = await makeApp();
    const [other] = await pg.handle.db.insert(t.workspaces).values({ name: `other-${seq++}` }).returning();
    const agent = await makeAgent(other!.id);
    const [c] = await pg.handle.db
      .insert(t.evalCases)
      .values({
        workspaceId: other!.id,
        ownerKind: 'agent',
        ownerId: agent.id,
        name: 'foreign',
        inputDiff: oneFileDiff('a.ts', LINES),
        expectedOutput: [],
      })
      .returning();

    expect((await app.inject({ method: 'GET', url: `/agents/${agent.id}/eval-cases` })).statusCode).toBe(404);
    expect((await app.inject({ method: 'POST', url: `/agents/${agent.id}/eval-runs` })).statusCode).toBe(404);
    expect((await app.inject({ method: 'GET', url: `/eval-cases/${c!.id}` })).statusCode).toBe(404);
    expect((await app.inject({ method: 'DELETE', url: `/eval-cases/${c!.id}` })).statusCode).toBe(404);
    expect(
      (await app.inject({ method: 'PUT', url: `/eval-cases/${c!.id}`, payload: caseInput('a.ts') })).statusCode,
    ).toBe(404);
    expect((await app.inject({ method: 'GET', url: `/eval-runs/${c!.id}` })).statusCode).toBe(404);
  });
});
