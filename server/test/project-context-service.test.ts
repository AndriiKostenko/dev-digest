import { describe, it, expect, beforeEach } from 'vitest';
import { MockDocumentSource } from '../src/adapters/mocks.js';
import { ProjectContextService } from '../src/modules/project-context/service.js';
import { DEFAULT_CONTEXT_GLOBS } from '../src/modules/project-context/domain.js';
import type { ProjectContextRepository, RunAttachedPaths } from '../src/modules/project-context/ports.js';
import { AppError } from '../src/platform/errors.js';

const WS = 'ws-1';
const ROOT = '/clones/acme';

/** In-memory port fake: one repo, agents and skills in WS, attachments as arrays. */
class FakeRepo implements ProjectContextRepository {
  repos: Record<string, string | null> = { 'repo-1': ROOT, 'repo-nc': null, 'repo-gone': '/clones/gone' };
  agents = new Map<string, string[]>([['agent-1', []]]);
  skills = new Map<string, string[]>([['skill-1', []]]);
  sets = 0;
  async findRepoClone(ws: string, repoId: string) {
    if (ws !== WS || !(repoId in this.repos)) return null;
    return { clonePath: this.repos[repoId]! };
  }
  async agentExists(ws: string, id: string) {
    return ws === WS && this.agents.has(id);
  }
  async skillExists(ws: string, id: string) {
    return ws === WS && this.skills.has(id);
  }
  async getAgentPaths(_ws: string, id: string) {
    return [...(this.agents.get(id) ?? [])];
  }
  async getSkillPaths(_ws: string, id: string) {
    return [...(this.skills.get(id) ?? [])];
  }
  async setAgentPaths(ws: string, id: string, paths: string[]) {
    if (!(await this.agentExists(ws, id))) return false;
    this.sets++;
    this.agents.set(id, [...paths]);
    return true;
  }
  async setSkillPaths(ws: string, id: string, paths: string[]) {
    if (!(await this.skillExists(ws, id))) return false;
    this.sets++;
    this.skills.set(id, [...paths]);
    return true;
  }
  async runPaths(): Promise<RunAttachedPaths> {
    return { agentPaths: [], skills: [] };
  }
  /** Enabled agents' attachments for the brief, in agent order. */
  brief: RunAttachedPaths[] = [];
  briefWorkspaces: string[] = [];
  async briefPaths(ws: string): Promise<RunAttachedPaths[]> {
    this.briefWorkspaces.push(ws);
    return ws === WS ? this.brief : [];
  }
  async countAgentsUsing(_ws: string, path: string) {
    return [...this.agents.values()].filter((p) => p.includes(path)).length;
  }
}

/** Counts calls so the cache test can see repeat lists skip tokenising. */
class CountingTokenizer {
  calls = 0;
  count(text: string) {
    this.calls++;
    return Math.ceil(text.length / 4);
  }
}

async function codeOf(p: Promise<unknown>): Promise<string> {
  try {
    await p;
  } catch (e) {
    return (e as AppError).code;
  }
  return 'resolved';
}

describe('ProjectContextService', () => {
  let repo: FakeRepo;
  let docs: MockDocumentSource;
  let tokens: CountingTokenizer;
  let svc: ProjectContextService;

  beforeEach(() => {
    repo = new FakeRepo();
    docs = new MockDocumentSource(
      {
        [ROOT]: {
          'docs/a.md': 'aaaa'.repeat(10),
          'docs/specs/b.md': 'bbbb',
          'insights/big.md': 'x'.repeat(102_401),
          'docs/escape.md': 'secret',
          'src/other.ts': 'code',
        },
      },
      new Set(['docs/escape.md']),
    );
    tokens = new CountingTokenizer();
    svc = new ProjectContextService({ repo, documents: docs, tokens, globs: DEFAULT_CONTEXT_GLOBS });
  });

  it('lists documents with type, size and tokens; too-large ones have null tokens (AC-1, AC-4, AC-5)', async () => {
    const list = await svc.listDocuments(WS, 'repo-1');
    expect(list.truncated).toBe(false);
    expect(list.globs).toEqual([...DEFAULT_CONTEXT_GLOBS]);
    expect(list.files).toEqual([
      { path: 'docs/a.md', type: 'docs', tokens: 10, too_large: false, size: 40 },
      { path: 'docs/specs/b.md', type: 'specs', tokens: 1, too_large: false, size: 4 },
      { path: 'insights/big.md', type: 'insights', tokens: null, too_large: true, size: 102_401 },
    ]);
    expect(docs.reads).not.toContain('insights/big.md');
  });

  it('caches token counts across lists (NFR-1)', async () => {
    await svc.listDocuments(WS, 'repo-1');
    const first = tokens.calls;
    expect(first).toBe(2);
    await svc.listDocuments(WS, 'repo-1');
    expect(tokens.calls).toBe(first);
  });

  it('reports clone_not_ready when the clone is unset or missing on disk (AC-11)', async () => {
    expect(await codeOf(svc.listDocuments(WS, 'repo-nc'))).toBe('clone_not_ready');
    expect(await codeOf(svc.listDocuments(WS, 'repo-gone'))).toBe('clone_not_ready');
    expect(await codeOf(svc.listDocuments(WS, 'repo-x'))).toBe('not_found');
    expect(await codeOf(svc.listDocuments('other-ws', 'repo-1'))).toBe('not_found');
  });

  it('reads a listed document (AC-8)', async () => {
    const doc = await svc.readDocument(WS, 'repo-1', 'docs/specs/b.md');
    expect(doc).toMatchObject({ path: 'docs/specs/b.md', type: 'specs', content: 'bbbb', too_large: false });
  });

  it('rejects bad paths before any read, unlisted with 404, too large with 400 (AC-9, AC-10)', async () => {
    expect(await codeOf(svc.readDocument(WS, 'repo-1', '../x.md'))).toBe('invalid_document_path');
    expect(await codeOf(svc.readDocument(WS, 'repo-1', '/etc/x.md'))).toBe('invalid_document_path');
    expect(await codeOf(svc.readDocument(WS, 'repo-1', 'src/other.ts'))).toBe('invalid_document_path');
    expect(await codeOf(svc.readDocument(WS, 'repo-1', 'docs/escape.md'))).toBe('invalid_document_path');
    expect(docs.reads).toEqual([]);
    expect(await codeOf(svc.readDocument(WS, 'repo-1', 'docs/none.md'))).toBe('not_found');
    expect(await codeOf(svc.readDocument(WS, 'repo-1', 'insights/big.md'))).toBe('document_too_large');
  });

  it('saves agent paths in order, deduplicated, allowing paths absent from the repo (AC-21, D1, D8)', async () => {
    const out = await svc.saveAgentAttachments(WS, 'agent-1', {
      paths: ['docs/specs/b.md', 'docs/a.md', 'docs/specs/b.md', 'docs/not-here.md'],
      repo_id: 'repo-1',
    });
    expect(out.paths).toEqual(['docs/specs/b.md', 'docs/a.md', 'docs/not-here.md']);
    expect((await svc.getAgentAttachments(WS, 'agent-1')).paths).toEqual(out.paths);
  });

  it('rejects a too-large or escaping path on save and stores nothing (AC-6, AC-9)', async () => {
    expect(
      await codeOf(svc.saveAgentAttachments(WS, 'agent-1', { paths: ['insights/big.md'], repo_id: 'repo-1' })),
    ).toBe('document_too_large');
    expect(
      await codeOf(svc.saveSkillAttachments(WS, 'skill-1', { paths: ['docs/escape.md'], repo_id: 'repo-1' })),
    ).toBe('invalid_document_path');
    expect(await codeOf(svc.saveSkillAttachments(WS, 'skill-1', { paths: ['docs/../x.md'] }))).toBe(
      'invalid_document_path',
    );
    expect(repo.sets).toBe(0);
  });

  it('applies only the syntax rules without a repo or with a clone that is not ready (A1)', async () => {
    await svc.saveSkillAttachments(WS, 'skill-1', { paths: ['insights/big.md'] });
    await svc.saveSkillAttachments(WS, 'skill-1', { paths: ['docs/x.md'], repo_id: 'repo-nc' });
    expect((await svc.getSkillAttachments(WS, 'skill-1')).paths).toEqual(['docs/x.md']);
  });

  it('returns 404 for an unknown agent, skill or repo', async () => {
    expect(await codeOf(svc.getAgentAttachments(WS, 'nope'))).toBe('not_found');
    expect(await codeOf(svc.saveSkillAttachments(WS, 'nope', { paths: [] }))).toBe('not_found');
    expect(await codeOf(svc.saveAgentAttachments(WS, 'agent-1', { paths: [], repo_id: 'repo-x' }))).toBe(
      'not_found',
    );
  });

  it('counts usage and validates the path (AC-54)', async () => {
    await svc.saveAgentAttachments(WS, 'agent-1', { paths: ['docs/a.md'] });
    expect(await svc.usage(WS, 'docs/a.md')).toEqual({ path: 'docs/a.md', agents: 1 });
    expect(await codeOf(svc.usage(WS, 'docs/a.txt'))).toBe('invalid_document_path');
  });

  describe('forBrief (SPEC-04 AC-36)', () => {
    it('reads the union of enabled agents’ paths in order and skips unreadable ones', async () => {
      repo.brief = [
        { agentPaths: ['docs/specs/b.md', 'docs/none.md'], skills: [{ enabled: true, paths: ['docs/a.md'] }] },
        { agentPaths: ['docs/a.md', 'insights/big.md', '../x.md'], skills: [] },
      ];
      const out = await svc.forBrief(WS, ROOT);
      expect(out.missingReason).toBeNull();
      expect(out.docs).toEqual([
        { path: 'docs/specs/b.md', text: 'bbbb' },
        { path: 'docs/a.md', text: 'aaaa'.repeat(10) },
      ]);
      expect(repo.briefWorkspaces).toEqual([WS]);
    });

    it('reports "none attached" when no enabled agent attaches a document', async () => {
      repo.brief = [{ agentPaths: [], skills: [{ enabled: false, paths: ['docs/a.md'] }] }];
      expect(await svc.forBrief(WS, ROOT)).toEqual({
        docs: [],
        missingReason: 'no documents attached to enabled agents',
      });
      expect(docs.reads).toEqual([]);
    });

    it('reports "clone missing" when the clone is unset or gone', async () => {
      repo.brief = [{ agentPaths: ['docs/a.md'], skills: [] }];
      const expected = { docs: [], missingReason: 'repo clone not available' };
      expect(await svc.forBrief(WS, null)).toEqual(expected);
      expect(await svc.forBrief(WS, '/clones/gone')).toEqual(expected);
    });

    it('reports "none readable" when every attached document fails to read', async () => {
      repo.brief = [{ agentPaths: ['docs/none.md', 'insights/big.md', 'docs/escape.md'], skills: [] }];
      expect(await svc.forBrief(WS, ROOT)).toEqual({
        docs: [],
        missingReason: 'no attached document could be read',
      });
    });
  });
});
