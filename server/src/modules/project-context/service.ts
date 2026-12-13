import {
  CONTEXT_MAX_DOC_BYTES,
  CONTEXT_MAX_DOCS,
  CONTEXT_RUN_TOKEN_BUDGET,
  type ContextAttachments,
  type ContextDocument,
  type ContextDocumentList,
  type ContextUsage,
  type ProjectContextEntry,
  type SaveContextAttachments,
  type SpecFile,
} from '@devdigest/shared';
import { renderProjectContext, type ProjectContextDoc } from '@devdigest/reviewer-core';
import type { DocumentEntry, DocumentListing, DocumentSource } from '../../adapters/documents/index.js';
import { AppError, NotFoundError } from '../../platform/errors.js';
import { mapLimit } from '../../platform/map-limit.js';
import {
  BRIEF_SPECS_MISSING,
  briefContextPaths,
  documentType,
  makeDocMatcher,
  projectContextFor,
  selectWithinBudget,
  summarizeProjectContext,
  uniquePaths,
  validateDocPath,
  type CollectedDoc,
  type ProjectContextSummary,
  type RunSource,
} from './domain.js';
import type { ProjectContextRepository, TokenCounter } from './ports.js';

export interface ProjectContextRunInput {
  workspaceId: string;
  agentId: string;
  /** The repo's default-branch clone (`repos.clone_path`); null while not cloned. */
  clonePath: string | null;
  source: RunSource;
  /** Called before each document read; throws to abort a cancelled run. */
  checkCancelled?: () => void;
}

export interface ProjectContextRun {
  /** Documents to inject, in collection order (empty → no section). */
  docs: ProjectContextDoc[];
  /** One entry per collected path (trace `project_context`). */
  entries: ProjectContextEntry[];
  /** Tokens of the rendered `## Project context` section; null when nothing is injected. */
  specsTokens: number | null;
  summary: ProjectContextSummary;
}

/** The review executor's narrow view of the ProjectContextService. */
export type ProjectContextRunPort = Pick<ProjectContextService, 'forRun'>;

/** SPEC-04: spec documents for a PR brief. */
export interface ProjectContextBrief {
  /** Readable documents in collection order. */
  docs: { path: string; text: string }[];
  /** Why there are no documents (AC-36); null when at least one was read. */
  missingReason: string | null;
}

/** The brief module's narrow view of the ProjectContextService. */
export type ProjectContextBriefPort = Pick<ProjectContextService, 'forBrief'>;

export interface ProjectContextDeps {
  repo: ProjectContextRepository;
  documents: DocumentSource;
  tokens: TokenCounter;
  /** Search globs (config or the domain default). */
  globs: readonly string[];
}

/** Parallel document reads while listing (NFR-1: 1,000 documents within 2 s). */
const READ_CONCURRENCY = 16;

/** Token counts kept per file version; cleared when it grows past this many entries. */
const TOKEN_CACHE_MAX = 10_000;

/**
 * Application ring: Project Context use cases — list and read a repo's
 * documents, save and read the ordered paths attached to agents and skills,
 * and count the agents that use a document. One instance per Container
 * (module.ts), so the token-count cache is shared by all requests.
 */
export class ProjectContextService {
  private readonly matches: (rel: string) => boolean;
  /** `realPath|mtimeMs|size` → tokens (NFR-1: repeat lists skip tokenising). */
  private readonly tokenCache = new Map<string, number>();

  constructor(private readonly deps: ProjectContextDeps) {
    this.matches = makeDocMatcher(deps.globs);
  }

  /** AC-1, AC-4, AC-5, AC-7, AC-11. */
  async listDocuments(workspaceId: string, repoId: string): Promise<ContextDocumentList> {
    const root = await this.readyClone(workspaceId, repoId);
    const listing = await this.listing(root);
    const files: SpecFile[] = await mapLimit(listing.files, READ_CONCURRENCY, async (entry) => ({
      path: entry.path,
      type: documentType(entry.path),
      tokens: entry.tooLarge ? null : await this.tokensOf(root, entry),
      too_large: entry.tooLarge,
      size: entry.size,
    }));
    return { files, truncated: listing.truncated, globs: [...this.deps.globs] };
  }

  /** AC-8, AC-9, AC-10: validate, check containment, membership (404), then read. */
  async readDocument(workspaceId: string, repoId: string, path: string): Promise<ContextDocument> {
    validateDocPath(path);
    const root = await this.readyClone(workspaceId, repoId);
    await this.assertInside(root, path);
    const entry = (await this.listing(root)).files.find((f) => f.path === path);
    if (!entry) throw new NotFoundError('Document not found in this repo', { path });
    if (entry.tooLarge) throw tooLarge(path);
    const content = await this.deps.documents.read(root, path, CONTEXT_MAX_DOC_BYTES);
    if (content === null) throw new NotFoundError('Document not found in this repo', { path });
    return {
      path,
      type: documentType(path),
      tokens: this.deps.tokens.count(content),
      too_large: false,
      size: entry.size,
      content,
    };
  }

  async getAgentAttachments(workspaceId: string, agentId: string): Promise<ContextAttachments> {
    if (!(await this.deps.repo.agentExists(workspaceId, agentId))) throw new NotFoundError('Agent not found');
    return { paths: await this.deps.repo.getAgentPaths(workspaceId, agentId) };
  }

  async getSkillAttachments(workspaceId: string, skillId: string): Promise<ContextAttachments> {
    if (!(await this.deps.repo.skillExists(workspaceId, skillId))) throw new NotFoundError('Skill not found');
    return { paths: await this.deps.repo.getSkillPaths(workspaceId, skillId) };
  }

  /** AC-6, AC-9, AC-21, AC-23. Never touches the agent's version (D11). */
  async saveAgentAttachments(
    workspaceId: string,
    agentId: string,
    input: SaveContextAttachments,
  ): Promise<ContextAttachments> {
    if (!(await this.deps.repo.agentExists(workspaceId, agentId))) throw new NotFoundError('Agent not found');
    const paths = await this.checkedPaths(workspaceId, input);
    if (!(await this.deps.repo.setAgentPaths(workspaceId, agentId, paths))) {
      throw new NotFoundError('Agent not found');
    }
    return { paths };
  }

  /** AC-6, AC-9, AC-22, AC-24. Never touches the skill's version (D11). */
  async saveSkillAttachments(
    workspaceId: string,
    skillId: string,
    input: SaveContextAttachments,
  ): Promise<ContextAttachments> {
    if (!(await this.deps.repo.skillExists(workspaceId, skillId))) throw new NotFoundError('Skill not found');
    const paths = await this.checkedPaths(workspaceId, input);
    if (!(await this.deps.repo.setSkillPaths(workspaceId, skillId, paths))) {
      throw new NotFoundError('Skill not found');
    }
    return { paths };
  }

  /** AC-54. */
  async usage(workspaceId: string, path: string): Promise<ContextUsage> {
    validateDocPath(path);
    return { path, agents: await this.deps.repo.countAgentsUsing(workspaceId, path) };
  }

  /**
   * AC-37–AC-42, AC-45: the project context for one review run. Collects the
   * agent's and its enabled skills' paths (domain order + dedup), reads each
   * from the default-branch clone's working tree (never the PR ref), marks
   * invalid, unreadable or >100 KB paths `missing`, then applies the token budget.
   */
  async forRun(input: ProjectContextRunInput): Promise<ProjectContextRun> {
    const attached = input.source === 'ci' ? null : await this.deps.repo.runPaths(input.workspaceId, input.agentId);
    const paths = attached ? projectContextFor(input.source, attached.agentPaths, attached.skills) : [];
    const root =
      paths.length > 0 && input.clonePath && (await this.deps.documents.rootExists(input.clonePath))
        ? input.clonePath
        : null;
    const collected: CollectedDoc[] = [];
    for (const path of paths) {
      input.checkCancelled?.();
      collected.push({ path, text: root ? await this.readForRun(root, path) : null });
    }
    const count = (text: string) => this.deps.tokens.count(text);
    const { docs, entries } = selectWithinBudget(collected, count, CONTEXT_RUN_TOKEN_BUDGET);
    const section = renderProjectContext(docs);
    return {
      docs,
      entries,
      specsTokens: section ? count(section) : null,
      summary: summarizeProjectContext(entries),
    };
  }

  /**
   * SPEC-04 (AC-36): spec documents for a PR brief — the union of every enabled
   * agent's attached paths, read from the default-branch clone with the run's
   * rules (100 KB per document). Unreadable paths are skipped; `missingReason`
   * says why there are none. No token budget here: the brief cuts its own facts.
   */
  async forBrief(workspaceId: string, clonePath: string | null): Promise<ProjectContextBrief> {
    const paths = briefContextPaths(await this.deps.repo.briefPaths(workspaceId));
    if (paths.length === 0) return { docs: [], missingReason: BRIEF_SPECS_MISSING.noneAttached };
    if (!clonePath || !(await this.deps.documents.rootExists(clonePath))) {
      return { docs: [], missingReason: BRIEF_SPECS_MISSING.cloneMissing };
    }
    const docs: ProjectContextBrief['docs'] = [];
    for (const path of paths) {
      const text = await this.readForRun(clonePath, path);
      if (text !== null) docs.push({ path, text });
    }
    return { docs, missingReason: docs.length > 0 ? null : BRIEF_SPECS_MISSING.noneReadable };
  }

  /** A stored path's text for a run, or null when it is invalid, missing, outside the clone or too large. */
  private async readForRun(root: string, path: string): Promise<string | null> {
    try {
      validateDocPath(path);
    } catch {
      return null;
    }
    return this.deps.documents.read(root, path, CONTEXT_MAX_DOC_BYTES);
  }

  /**
   * Validate every submitted path. With a `repo_id` whose clone is ready, each
   * path must stay inside the clone and must not be a listed `too_large`
   * document. Paths not found in the repo are allowed (D1, D8). Duplicates keep
   * their first position.
   */
  private async checkedPaths(workspaceId: string, input: SaveContextAttachments): Promise<string[]> {
    for (const p of input.paths) validateDocPath(p);
    const paths = uniquePaths(input.paths);
    if (!input.repo_id) return paths;
    const repo = await this.deps.repo.findRepoClone(workspaceId, input.repo_id);
    if (!repo) throw new NotFoundError('Repo not found');
    const root = repo.clonePath;
    if (!root || !(await this.deps.documents.rootExists(root))) return paths;
    for (const p of paths) await this.assertInside(root, p);
    const tooLargePaths = new Set((await this.listing(root)).files.filter((f) => f.tooLarge).map((f) => f.path));
    const bad = paths.find((p) => tooLargePaths.has(p));
    if (bad) throw tooLarge(bad);
    return paths;
  }

  /** The clone root, or `clone_not_ready` (409) when the repo has no finished clone (AC-11, A4). */
  private async readyClone(workspaceId: string, repoId: string): Promise<string> {
    const repo = await this.deps.repo.findRepoClone(workspaceId, repoId);
    if (!repo) throw new NotFoundError('Repo not found');
    if (!repo.clonePath || !(await this.deps.documents.rootExists(repo.clonePath))) {
      throw new AppError('clone_not_ready', 'The repo clone is not ready yet. Sync the repo and try again.');
    }
    return repo.clonePath;
  }

  private async assertInside(root: string, path: string): Promise<void> {
    if (!(await this.deps.documents.resolvesInside(root, path))) {
      throw new AppError('invalid_document_path', 'Invalid document path: resolves outside the repo clone', undefined, {
        path,
      });
    }
  }

  private listing(root: string): Promise<DocumentListing> {
    return this.deps.documents.list(root, this.matches, {
      maxDocs: CONTEXT_MAX_DOCS,
      maxBytes: CONTEXT_MAX_DOC_BYTES,
    });
  }

  /** Raw document tokens, cached by real path + mtime + size; null when the file can no longer be read. */
  private async tokensOf(root: string, entry: DocumentEntry): Promise<number | null> {
    const key = `${entry.realPath}|${entry.mtimeMs}|${entry.size}`;
    const hit = this.tokenCache.get(key);
    if (hit !== undefined) return hit;
    const text = await this.deps.documents.read(root, entry.path, CONTEXT_MAX_DOC_BYTES);
    if (text === null) return null;
    const tokens = this.deps.tokens.count(text);
    if (this.tokenCache.size >= TOKEN_CACHE_MAX) this.tokenCache.clear();
    this.tokenCache.set(key, tokens);
    return tokens;
  }
}

function tooLarge(path: string): AppError {
  return new AppError('document_too_large', 'Document is larger than 100 KB', undefined, { path });
}
