import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdtemp, mkdir, writeFile, rm, symlink, chmod } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { waitForPrRuns } from './helpers/runs.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import * as t from '../src/db/schema.js';
import { MockGitClient, MockLLMProvider, MockSecretsProvider } from '../src/adapters/mocks.js';
import { RunTrace, type Review } from '@devdigest/shared';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

if (!hasDocker) {
  // eslint-disable-next-line no-console
  console.warn('[project-context-run] Docker not available — skipping integration tests.');
}

const DIFF = `diff --git a/src/fees.ts b/src/fees.ts
--- a/src/fees.ts
+++ b/src/fees.ts
@@ -1,2 +1,3 @@
 export const a = 1;
+export const fee = (x: number) => (x > 100 ? x * 0.02 : 0);
 export const b = 2;`;

const REVIEW: Review = { verdict: 'approve', summary: 'ok', score: 90, findings: [] };

/** ~12.5K tokens each: together they pass the 20,000-token run budget. */
const BIG = ' word'.repeat(12_500);

function git(cwd: string, ...args: string[]): string {
  return execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], {
    cwd,
    encoding: 'utf8',
  }).trim();
}

/**
 * SPEC-01 run injection, DB-backed: a real review run (mock LLM, no keys)
 * collects attached documents in order, reads them from the default-branch
 * clone, applies the token budget and records the result in the trace.
 */
d('project context in review runs (Testcontainers pg)', () => {
  let pg: PgFixture;
  let app: Awaited<ReturnType<typeof buildApp>>;
  let llm: MockLLMProvider;
  let base: string;
  let workspaceId: string;
  let prId: string;
  let prBranchSha: string;
  let runsSoFar = 0;

  beforeAll(async () => {
    base = await mkdtemp(join(tmpdir(), 'dd-pc-run-it-'));
    const clone = join(base, 'clone');
    await mkdir(join(clone, 'docs'), { recursive: true });
    await writeFile(join(clone, 'docs/a.md'), '# A\n\nRule A: keep handlers thin.\n');
    await writeFile(join(clone, 'docs/b.md'), '# B\n\nRule B: no raw SQL in routes.\n');
    await writeFile(join(clone, 'docs/shared.md'), '# Shared\n\nMAIN BRANCH RULE\n');
    await writeFile(join(clone, 'docs/off.md'), '# Off\n\nDISABLED SKILL RULE\n');
    await writeFile(join(clone, 'docs/big1.md'), `# Big 1\n${BIG}\n`);
    await writeFile(join(clone, 'docs/big2.md'), `# Big 2\n${BIG}\n`);
    // A default-branch clone whose PR branch changes docs/shared.md; the run must
    // read the working tree (default branch), never the PR ref (AC-39).
    git(clone, 'init', '-q', '-b', 'main');
    git(clone, 'add', '.');
    git(clone, 'commit', '-q', '-m', 'main');
    git(clone, 'checkout', '-q', '-b', 'pr-branch');
    await writeFile(join(clone, 'docs/shared.md'), '# Shared\n\nPR BRANCH RULE\n');
    git(clone, 'commit', '-q', '-am', 'pr');
    prBranchSha = git(clone, 'rev-parse', 'HEAD');
    git(clone, 'checkout', '-q', 'main');

    // AC-41 at run time: attached paths that exist but cannot be used. Created after
    // the commits so git never has to read them.
    await writeFile(join(clone, 'docs/huge.md'), `# Huge\nHUGE DOC RULE\n${'x'.repeat(102_401)}`);
    await writeFile(join(base, 'outside.md'), '# Outside\n\nOUTSIDE SECRET\n');
    await symlink(join(base, 'outside.md'), join(clone, 'docs/escape.md'));
    await mkdir(join(clone, 'docs/dir.md'));
    await writeFile(join(clone, 'docs/locked.md'), '# Locked\n\nLOCKED RULE\n');
    await chmod(join(clone, 'docs/locked.md'), 0o000);

    pg = await startPg();
    await seed(pg.handle.db);
    const db = pg.handle.db;
    const [ws] = await db.select().from(t.workspaces);
    workspaceId = ws!.id;

    const [repo] = await db
      .insert(t.repos)
      .values({ workspaceId, owner: 'acme', name: 'ctx-run', fullName: 'acme/ctx-run', clonePath: clone })
      .returning();
    const [pr] = await db
      .insert(t.pullRequests)
      .values({
        workspaceId,
        repoId: repo!.id,
        number: 901,
        title: 'Add fees',
        author: 'dev',
        branch: 'pr-branch',
        base: 'main',
        headSha: prBranchSha,
        additions: 1,
        deletions: 0,
        filesCount: 1,
        status: 'needs_review',
      })
      .returning();
    prId = pr!.id;
    await db.insert(t.prFiles).values({
      prId,
      path: 'src/fees.ts',
      additions: 1,
      deletions: 0,
      patch: '@@ -1,2 +1,3 @@\n export const a = 1;\n+export const fee = (x: number) => (x > 100 ? x * 0.02 : 0);\n export const b = 2;',
    });

    llm = new MockLLMProvider('openai', { structured: REVIEW });
    app = await buildApp({
      config: loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv),
      db,
      overrides: {
        // No real keys: nothing here may reach a model or GitHub with a developer's stored keys.
        secrets: new MockSecretsProvider({}),
        git: new MockGitClient({ diff: DIFF }),
        llm: { openai: llm },
      },
    });
  });

  afterAll(async () => {
    await app?.close();
    await pg?.stop();
    if (base) await rm(base, { recursive: true, force: true });
  });

  async function mkAgent(name: string, paths: string[]): Promise<string> {
    const [a] = await pg.handle.db
      .insert(t.agents)
      .values({ workspaceId, name, provider: 'openai', model: 'gpt-4.1', systemPrompt: `PROMPT ${name}` })
      .returning();
    if (paths.length > 0) {
      await pg.handle.db.insert(t.agentContextDocs).values(paths.map((path, position) => ({ agentId: a!.id, path, position })));
    }
    return a!.id;
  }

  async function mkSkill(name: string, enabled: boolean, paths: string[]): Promise<string> {
    const [s] = await pg.handle.db
      .insert(t.skills)
      .values({ workspaceId, name, description: 'd', type: 'rubric', source: 'manual', body: `Body ${name}.`, enabled })
      .returning();
    await pg.handle.db.insert(t.skillContextDocs).values(paths.map((path, position) => ({ skillId: s!.id, path, position })));
    return s!.id;
  }

  /** Run one agent on the PR; returns the run row, its trace and the user message the LLM got. */
  async function run(agentId: string, name: string) {
    const res = await app.inject({ method: 'POST', url: `/pulls/${prId}/review`, payload: { agentId } });
    expect(res.statusCode).toBe(200);
    const runId: string = res.json().runs[0].run_id;
    runsSoFar++;
    await waitForPrRuns(pg.handle.db, prId, { expected: runsSoFar });
    const [row] = await pg.handle.db.select().from(t.agentRuns).where(eq(t.agentRuns.id, runId));
    const trace = RunTrace.parse((await app.inject({ method: 'GET', url: `/runs/${runId}/trace` })).json());
    const call = llm.calls.find((c) => {
      if (c.method !== 'completeStructured') return false;
      const msgs = (c.req as { messages: Array<{ role: string; content: string }> }).messages;
      return msgs.some((m) => m.role === 'system' && m.content.includes(`PROMPT ${name}`));
    });
    const messages = (call!.req as { messages: Array<{ role: string; content: string }> }).messages;
    const system = messages.find((m) => m.role === 'system')!.content;
    const user = messages.find((m) => m.role === 'user')!.content;
    return { row: row!, trace, system, user };
  }

  it('injects agent then enabled-skill docs in order, once each, from the default branch; missing is recorded (AC-37–AC-41, AC-46–AC-48)', async () => {
    const agentId = await mkAgent('ctx-order', ['docs/a.md', 'docs/missing.md', 'docs/shared.md']);
    const on = await mkSkill('ctx-on', true, ['docs/shared.md', 'docs/b.md']);
    const off = await mkSkill('ctx-off', false, ['docs/off.md']);
    await pg.handle.db.insert(t.agentSkills).values([
      { agentId, skillId: off, order: 0 },
      { agentId, skillId: on, order: 1 },
    ]);

    const { row, trace, system, user } = await run(agentId, 'ctx-order');
    expect(row.status).toBe('done');

    // AC-37, AC-38, AC-41, AC-47: one entry per collected path, in order; the disabled skill adds nothing.
    expect(trace.project_context?.map((e) => [e.path, e.status])).toEqual([
      ['docs/a.md', 'read'],
      ['docs/missing.md', 'missing'],
      ['docs/shared.md', 'read'],
      ['docs/b.md', 'read'],
    ]);
    expect(trace.project_context?.find((e) => e.path === 'docs/missing.md')?.tokens).toBe(0);
    expect(trace.project_context?.filter((e) => e.status === 'read').every((e) => e.tokens > 0)).toBe(true);
    // AC-46: injected paths only, in prompt order.
    expect(trace.specs_read).toEqual(['docs/a.md', 'docs/shared.md', 'docs/b.md']);

    // AC-40: documents in the user message, in order, labelled by path; never in the system message.
    const iA = user.indexOf('source="docs/a.md"');
    const iShared = user.indexOf('source="docs/shared.md"');
    const iB = user.indexOf('source="docs/b.md"');
    expect(iA).toBeGreaterThan(user.indexOf('## Project context'));
    expect(iShared).toBeGreaterThan(iA);
    expect(iB).toBeGreaterThan(iShared);
    expect(user.split('source="docs/shared.md"')).toHaveLength(2);
    expect(user).not.toContain('docs/missing.md');
    expect(user).not.toContain('DISABLED SKILL RULE');
    expect(system).not.toContain('## Project context');

    // AC-39: the default-branch working tree, not the PR ref.
    expect(user).toContain('MAIN BRANCH RULE');
    expect(user).not.toContain('PR BRANCH RULE');

    // AC-48: the trace holds exactly the section sent in the user message.
    const specs = trace.prompt_assembly.specs!;
    expect(specs.startsWith('## Project context\n')).toBe(true);
    expect(user).toContain(specs);
    expect(trace.prompt_assembly.specs_tokens).toBeGreaterThan(0);

    const log = trace.log.map((e) => e.msg).join('\n');
    expect(log).toMatch(/Project context: 3 read, 1 missing, 0 cut → \d+ tokens/);
  });

  it('skips attached docs that are too large or unreadable, records them missing, and the run finishes (AC-41)', async () => {
    // docs/locked.md is chmod 000: unreadable for a non-root user only; root reads it anyway.
    const isRoot = process.getuid?.() === 0;
    const unusable = ['docs/huge.md', 'docs/escape.md', 'docs/dir.md', ...(isRoot ? [] : ['docs/locked.md'])];
    const agentId = await mkAgent('ctx-unusable', ['docs/a.md', ...unusable]);
    const { row, trace, user } = await run(agentId, 'ctx-unusable');

    expect(row.status).toBe('done');
    expect(trace.project_context?.map((e) => [e.path, e.status])).toEqual([
      ['docs/a.md', 'read'],
      ...unusable.map((p) => [p, 'missing']),
    ]);
    expect(trace.project_context?.filter((e) => e.status === 'missing').every((e) => e.tokens === 0)).toBe(true);
    expect(trace.specs_read).toEqual(['docs/a.md']);
    expect(user).toContain('source="docs/a.md"');
    for (const p of unusable) expect(user).not.toContain(`source="${p}"`);
    expect(user).not.toContain('HUGE DOC RULE');
    expect(user).not.toContain('OUTSIDE SECRET');
    expect(user).not.toContain('LOCKED RULE');
    const log = trace.log.map((e) => e.msg).join('\n');
    expect(log).toMatch(new RegExp(`Project context: 1 read, ${unusable.length} missing, 0 cut → \\d+ tokens`));
  });

  it('cuts the document that would pass the 20,000-token budget (AC-42)', async () => {
    const agentId = await mkAgent('ctx-budget', ['docs/big1.md', 'docs/big2.md']);
    const { row, trace, user } = await run(agentId, 'ctx-budget');
    expect(row.status).toBe('done');
    expect(trace.project_context?.map((e) => [e.path, e.status])).toEqual([
      ['docs/big1.md', 'read'],
      ['docs/big2.md', 'cut'],
    ]);
    expect(trace.project_context?.every((e) => e.tokens > 12_000)).toBe(true);
    expect(trace.specs_read).toEqual(['docs/big1.md']);
    expect(user).toContain('source="docs/big1.md"');
    expect(user).not.toContain('source="docs/big2.md"');
    expect(trace.prompt_assembly.specs_tokens).toBeLessThanOrEqual(20_000);
  });

  it('an agent with nothing attached gets no section and an empty project context (AC-43)', async () => {
    const agentId = await mkAgent('ctx-none', []);
    const { row, trace, user } = await run(agentId, 'ctx-none');
    expect(row.status).toBe('done');
    expect(user).not.toContain('## Project context');
    expect(trace.specs_read).toEqual([]);
    expect(trace.project_context ?? []).toEqual([]);
    expect(trace.prompt_assembly.specs).toBeNull();
    expect(trace.prompt_assembly.specs_tokens ?? null).toBeNull();
  });
});
