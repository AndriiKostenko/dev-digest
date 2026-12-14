import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdtemp, mkdir, writeFile, symlink, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import * as t from '../src/db/schema.js';
import { MockGitClient, MockGitHubClient, MockSecretsProvider } from '../src/adapters/mocks.js';
import { ContextAttachments, ContextDocument, ContextDocumentList, ContextUsage } from '@devdigest/shared';
import { DrizzleProjectContextRepository } from '../src/modules/project-context/repository.js';
import { briefContextPaths } from '../src/modules/project-context/domain.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

if (!hasDocker) {
  // eslint-disable-next-line no-console
  console.warn('[project-context] Docker not available — skipping integration tests.');
}

/**
 * SPEC-01 Project Context API, DB-backed: discovery over a temp clone, document
 * reads with path rules, attachment storage without versioning, usage counts.
 */
d('project context API (Testcontainers pg)', () => {
  let pg: PgFixture;
  let app: Awaited<ReturnType<typeof buildApp>>;
  let base: string;
  let workspaceId: string;
  let repoId: string;
  let notClonedRepoId: string;
  let thousandRepoId: string;
  let overRepoId: string;
  let agentId: string;
  let agent2Id: string;
  let agent3Id: string;
  let skillId: string;
  let disabledSkillId: string;

  beforeAll(async () => {
    base = await mkdtemp(join(tmpdir(), 'dd-pc-it-'));
    const clone = join(base, 'clone');
    for (const dir of ['docs/specs', '.devdigest/specs', '.git/docs', 'insights']) {
      await mkdir(join(clone, dir), { recursive: true });
    }
    await writeFile(join(base, 'secret.md'), '# secret\n');
    await writeFile(join(clone, 'docs/guide.md'), '# Guide\n\nModule api/ does not import db/ directly.\n');
    await writeFile(join(clone, 'docs/specs/feature.md'), '# Feature spec\n');
    await writeFile(join(clone, '.devdigest/specs/rules.md'), '# Rules\n');
    await writeFile(join(clone, '.git/docs/internal.md'), '# git internals\n');
    await writeFile(join(clone, 'insights/big.md'), 'x'.repeat(102_401));
    await symlink(join(base, 'secret.md'), join(clone, 'docs/escape.md'));

    // NFR-1 / AC-7: exactly 1,000 small documents, and 1,001.
    const thousand = join(base, 'thousand');
    const over = join(base, 'over');
    await mkdir(join(thousand, 'docs'), { recursive: true });
    await mkdir(join(over, 'docs'), { recursive: true });
    const names = Array.from({ length: 1001 }, (_, i) => `doc-${String(i).padStart(4, '0')}.md`);
    await Promise.all(
      names.flatMap((n, i) => [
        ...(i < 1000 ? [writeFile(join(thousand, 'docs', n), `# ${n}\n\nSome text for ${n}.\n`)] : []),
        writeFile(join(over, 'docs', n), `# ${n}\n`),
      ]),
    );

    pg = await startPg();
    await seed(pg.handle.db);
    const db = pg.handle.db;
    const [ws] = await db.select().from(t.workspaces);
    workspaceId = ws!.id;

    const mkRepo = async (name: string, clonePath: string | null) => {
      const [r] = await db
        .insert(t.repos)
        .values({ workspaceId, owner: 'acme', name, fullName: `acme/${name}`, clonePath })
        .returning();
      return r!.id;
    };
    repoId = await mkRepo('ctx', clone);
    notClonedRepoId = await mkRepo('ctx-not-cloned', null);
    thousandRepoId = await mkRepo('ctx-thousand', thousand);
    overRepoId = await mkRepo('ctx-over', over);

    const mkAgent = async (name: string, enabled = true) => {
      const [a] = await db
        .insert(t.agents)
        .values({ workspaceId, name, provider: 'openai', model: 'gpt-4o-mini', systemPrompt: 'Review.', enabled })
        .returning();
      return a!.id;
    };
    agentId = await mkAgent('ctx-agent');
    agent2Id = await mkAgent('ctx-agent-2', false);
    agent3Id = await mkAgent('ctx-agent-3');

    const mkSkill = async (name: string, enabled: boolean) => {
      const [s] = await db
        .insert(t.skills)
        .values({ workspaceId, name, description: 'd', type: 'rubric', source: 'manual', body: 'b', enabled })
        .returning();
      return s!.id;
    };
    skillId = await mkSkill('ctx-skill', true);
    disabledSkillId = await mkSkill('ctx-skill-off', false);
    await db.insert(t.agentSkills).values([
      { agentId: agent2Id, skillId, order: 0 },
      { agentId: agent3Id, skillId: disabledSkillId, order: 0 },
    ]);

    app = await buildApp({
      config: loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv),
      db,
      overrides: {
        // No real keys: nothing here may reach a model or GitHub with a developer's stored keys.
        secrets: new MockSecretsProvider({}),
        git: new MockGitClient(),
        github: new MockGitHubClient({ pulls: [] }),
      },
    });
  });

  afterAll(async () => {
    await app?.close();
    await pg?.stop();
    if (base) await rm(base, { recursive: true, force: true });
  });

  const get = (url: string) => app.inject({ method: 'GET', url });
  const put = (url: string, payload: unknown) => app.inject({ method: 'PUT', url, payload: payload as object });
  const fileUrl = (path: string) => `/repos/${repoId}/context/file?path=${encodeURIComponent(path)}`;

  it('lists matching documents with type, size and tokens; .git and escapes excluded (AC-1, AC-2, AC-3, AC-5)', async () => {
    const res = await get(`/repos/${repoId}/context`);
    expect(res.statusCode).toBe(200);
    const body = ContextDocumentList.parse(res.json());
    expect(body.truncated).toBe(false);
    expect(body.globs).toEqual(['**/{specs,docs,insights}/**/*.md']);
    expect(body.files.map((f) => f.path)).toEqual([
      '.devdigest/specs/rules.md',
      'docs/guide.md',
      'docs/specs/feature.md',
      'insights/big.md',
    ]);
    const byPath = Object.fromEntries(body.files.map((f) => [f.path, f]));
    expect(byPath['docs/specs/feature.md']).toMatchObject({ type: 'specs', too_large: false, size: 15 });
    expect(byPath['docs/guide.md']!.tokens).toBeGreaterThan(0);
    expect(byPath['insights/big.md']).toMatchObject({ type: 'insights', too_large: true, tokens: null });
    expect(byPath['insights/big.md']!.content ?? null).toBeNull();
  });

  it('returns clone_not_ready (409) for a repo without a clone (AC-11)', async () => {
    const res = await get(`/repos/${notClonedRepoId}/context`);
    expect(res.statusCode).toBe(409);
    expect(res.json().error.code).toBe('clone_not_ready');
  });

  it('lists exactly 1,000 documents within 2 s, and truncates 1,001 (AC-7, NFR-1)', async () => {
    const started = performance.now();
    const res = await get(`/repos/${thousandRepoId}/context`);
    const elapsed = performance.now() - started;
    expect(res.statusCode).toBe(200);
    const body = ContextDocumentList.parse(res.json());
    expect(body.files).toHaveLength(1000);
    expect(body.truncated).toBe(false);
    expect(body.files.every((f) => typeof f.tokens === 'number' && f.tokens > 0)).toBe(true);
    expect(elapsed).toBeLessThan(2000);

    const over = ContextDocumentList.parse((await get(`/repos/${overRepoId}/context`)).json());
    expect(over.files).toHaveLength(1000);
    expect(over.truncated).toBe(true);
    expect(over.files[999]!.path).toBe('docs/doc-0999.md');
  });

  it('reads one document (AC-8)', async () => {
    const res = await get(fileUrl('docs/guide.md'));
    expect(res.statusCode).toBe(200);
    const doc = ContextDocument.parse(res.json());
    expect(doc.content).toContain('does not import db/');
    expect(doc.type).toBe('docs');
  });

  it.each(['/etc/passwd.md', 'docs/../docs/guide.md', 'docs/guide.txt', 'docs/escape.md'])(
    'rejects %s with 400 invalid_document_path (AC-9)',
    async (p) => {
      const res = await get(fileUrl(p));
      expect(res.statusCode).toBe(400);
      expect(res.json().error.code).toBe('invalid_document_path');
    },
  );

  it('returns 404 for a valid path that is not listed (AC-10)', async () => {
    expect((await get(fileUrl('docs/none.md'))).statusCode).toBe(404);
    expect((await get(fileUrl('.git/docs/internal.md'))).statusCode).toBe(404);
  });

  it('saves agent and skill paths in order without versioning (AC-21–AC-24)', async () => {
    const db = pg.handle.db;
    const versionOf = async () => (await db.select().from(t.agents).where(eq(t.agents.id, agentId)))[0]!.version;
    const skillVersionOf = async () =>
      (await db.select().from(t.skills).where(eq(t.skills.id, skillId)))[0]!.version;
    const agentVersionRows = async () =>
      (await db.select().from(t.agentVersions).where(eq(t.agentVersions.agentId, agentId))).length;
    const skillVersionRows = async () =>
      (await db.select().from(t.skillVersions).where(eq(t.skillVersions.skillId, skillId))).length;
    const before = {
      v: await versionOf(),
      sv: await skillVersionOf(),
      av: await agentVersionRows(),
      svr: await skillVersionRows(),
    };

    const paths = ['docs/specs/feature.md', 'docs/guide.md', 'docs/not-in-repo.md'];
    const saved = await put(`/agents/${agentId}/context`, { paths, repo_id: repoId });
    expect(saved.statusCode).toBe(200);
    expect(ContextAttachments.parse(saved.json()).paths).toEqual(paths);
    // Reorder: the second save replaces the set.
    const reordered = [paths[1]!, paths[0]!];
    await put(`/agents/${agentId}/context`, { paths: reordered, repo_id: repoId });
    expect(ContextAttachments.parse((await get(`/agents/${agentId}/context`)).json()).paths).toEqual(reordered);

    const skillSave = await put(`/skills/${skillId}/context`, { paths: ['docs/guide.md'] });
    expect(skillSave.statusCode).toBe(200);
    expect(ContextAttachments.parse((await get(`/skills/${skillId}/context`)).json()).paths).toEqual([
      'docs/guide.md',
    ]);

    // Paths only: the link tables hold no text.
    const rows = await db.select().from(t.agentContextDocs).where(eq(t.agentContextDocs.agentId, agentId));
    expect(rows.map((r) => [r.path, r.position])).toEqual([
      ['docs/guide.md', 0],
      ['docs/specs/feature.md', 1],
    ]);

    expect(await versionOf()).toBe(before.v);
    expect(await skillVersionOf()).toBe(before.sv);
    expect(await agentVersionRows()).toBe(before.av);
    expect(await skillVersionRows()).toBe(before.svr);
  });

  it('rejects a too-large document and invalid paths on save with 400 (AC-6, AC-9)', async () => {
    const big = await put(`/agents/${agentId}/context`, { paths: ['insights/big.md'], repo_id: repoId });
    expect(big.statusCode).toBe(400);
    expect(big.json().error.code).toBe('document_too_large');
    for (const p of ['../x.md', '/abs.md', 'docs/a.txt']) {
      const res = await put(`/skills/${skillId}/context`, { paths: [p] });
      expect(res.statusCode).toBe(400);
      expect(res.json().error.code).toBe('invalid_document_path');
    }
    const escape = await put(`/agents/${agentId}/context`, { paths: ['docs/escape.md'], repo_id: repoId });
    expect(escape.statusCode).toBe(400);
    expect(escape.json().error.code).toBe('invalid_document_path');
    // The earlier save is unchanged.
    expect(ContextAttachments.parse((await get(`/agents/${agentId}/context`)).json()).paths).toEqual([
      'docs/guide.md',
      'docs/specs/feature.md',
    ]);
  });

  it('returns 404 for an unknown agent or skill', async () => {
    const unknown = '00000000-0000-4000-8000-000000000000';
    expect((await get(`/agents/${unknown}/context`)).statusCode).toBe(404);
    expect((await put(`/skills/${unknown}/context`, { paths: [] })).statusCode).toBe(404);
  });

  it('counts distinct agents using a path, directly or via an enabled skill (AC-54, D20)', async () => {
    // agent: direct · agent2 (disabled agent): via enabled skill · agent3: via disabled skill → not counted.
    await put(`/skills/${disabledSkillId}/context`, { paths: ['docs/guide.md'] });
    // agent2 also attaches it directly: still counted once.
    await put(`/agents/${agent2Id}/context`, { paths: ['docs/guide.md'] });
    const res = await get(`/context/usage?path=${encodeURIComponent('docs/guide.md')}`);
    expect(res.statusCode).toBe(200);
    expect(ContextUsage.parse(res.json())).toEqual({ path: 'docs/guide.md', agents: 2 });

    const none = ContextUsage.parse((await get('/context/usage?path=docs%2Fnobody.md')).json());
    expect(none.agents).toBe(0);
    expect((await get('/context/usage?path=..%2Fx.md')).statusCode).toBe(400);
  });

  it('collects brief paths from enabled agents only, workspace-scoped, in agent order (SPEC-04 AC-36)', async () => {
    const db = pg.handle.db;
    // agent (enabled) · agent2 (disabled) with an enabled skill · agent3 (enabled) with a disabled skill.
    await put(`/agents/${agentId}/context`, { paths: ['docs/specs/feature.md', 'docs/guide.md'] });
    await put(`/agents/${agent2Id}/context`, { paths: ['docs/disabled-agent.md'] });
    await put(`/skills/${skillId}/context`, { paths: ['docs/skill-of-disabled-agent.md'] });
    await put(`/agents/${agent3Id}/context`, { paths: ['docs/guide.md', 'docs/third.md'] });
    await put(`/skills/${disabledSkillId}/context`, { paths: ['docs/disabled-skill.md'] });

    const [other] = await db.insert(t.workspaces).values({ name: 'other-ws' }).returning();
    const [foreign] = await db
      .insert(t.agents)
      .values({ workspaceId: other!.id, name: 'foreign', provider: 'openai', model: 'gpt-4o-mini', systemPrompt: 'R.' })
      .returning();
    await db.insert(t.agentContextDocs).values({ agentId: foreign!.id, path: 'docs/foreign.md', position: 0 });

    const repo = new DrizzleProjectContextRepository(db);
    const mine = await repo.briefPaths(workspaceId);
    expect(briefContextPaths(mine)).toEqual(['docs/specs/feature.md', 'docs/guide.md', 'docs/third.md']);
    expect(mine.flatMap((a) => a.agentPaths)).not.toContain('docs/disabled-agent.md');
    expect(briefContextPaths(await repo.briefPaths(other!.id))).toEqual(['docs/foreign.md']);

    await db.delete(t.agents).where(eq(t.agents.id, foreign!.id));
    await db.delete(t.workspaces).where(eq(t.workspaces.id, other!.id));
  });
});
