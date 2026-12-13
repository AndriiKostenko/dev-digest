import { projectContextBlock, type ProjectContextDoc } from '@devdigest/reviewer-core';
import type { ContextDocType, ProjectContextEntry } from '@devdigest/shared';
import { AppError } from '../../platform/errors.js';

/**
 * Domain ring for Project Context: pure rules for which repo files are
 * documents, which paths a client may name, and which attached documents a run
 * injects. No I/O.
 */

/** Used when PROJECT_CONTEXT_GLOBS is not set (AC-2, D4). Dot-folders match; `.git/` never does. */
export const DEFAULT_CONTEXT_GLOBS: readonly string[] = ['**/{specs,docs,insights}/**/*.md'];

/** Heading of the prompt section; reviewer-core renders the same text. */
export const PROJECT_CONTEXT_HEADING = '## Project context';

const DOC_TYPES: readonly ContextDocType[] = ['specs', 'docs', 'insights'];

/**
 * Compile a glob into an anchored RegExp over a `/`-separated repo-relative
 * path. Supports `**` (any number of segments), `*` (within a segment), `?`
 * and `{a,b}`. A leading dot is an ordinary character, so dot-folders match.
 */
export function compileGlob(glob: string): RegExp {
  let re = '';
  let i = 0;
  let braceDepth = 0;
  while (i < glob.length) {
    const c = glob[i]!;
    if (c === '*') {
      if (glob[i + 1] === '*') {
        const atSegmentStart = i === 0 || glob[i - 1] === '/';
        if (atSegmentStart && glob[i + 2] === '/') {
          re += '(?:.*/)?';
          i += 3;
          continue;
        }
        re += '.*';
        i += 2;
        continue;
      }
      re += '[^/]*';
    } else if (c === '?') {
      re += '[^/]';
    } else if (c === '{') {
      braceDepth++;
      re += '(?:';
    } else if (c === '}' && braceDepth > 0) {
      braceDepth--;
      re += ')';
    } else if (c === ',' && braceDepth > 0) {
      re += '|';
    } else {
      re += c.replace(/[.+^$()|[\]\\]/g, '\\$&');
    }
    i++;
  }
  return new RegExp(`^${re}$`);
}

/** True when the path has a `.git` segment: never a document, whatever the globs say. */
function insideGit(rel: string): boolean {
  return rel.split('/').includes('.git');
}

/** Build the path predicate for a set of globs (any glob matches, never under `.git/`). */
export function makeDocMatcher(globs: readonly string[]): (rel: string) => boolean {
  const res = globs.map(compileGlob);
  return (rel) => !insideGit(rel) && res.some((r) => r.test(rel));
}

/**
 * Document type from the matching folder closest to the file (AC-3, D10):
 * `docs/specs/a.md` is `specs`. A path under none of them (custom globs) is `docs`.
 */
export function documentType(rel: string): ContextDocType {
  const dirs = rel.split('/').slice(0, -1);
  for (let i = dirs.length - 1; i >= 0; i--) {
    const d = dirs[i] as ContextDocType;
    if (DOC_TYPES.includes(d)) return d;
  }
  return 'docs';
}

/**
 * Path rules for any client-supplied document path (AC-9). Throws
 * `invalid_document_path` (400) for an empty or absolute path, a NUL byte,
 * a `..` segment or a missing `.md` suffix. Symlink containment needs the
 * filesystem and is checked by the use case.
 */
export function validateDocPath(rel: string): void {
  const reason = invalidReason(rel);
  if (reason) {
    throw new AppError('invalid_document_path', `Invalid document path: ${reason}`, undefined, {
      path: rel,
    });
  }
}

function invalidReason(rel: string): string | null {
  if (!rel) return 'empty';
  if (rel.includes('\0')) return 'contains a NUL byte';
  if (rel.startsWith('/') || rel.startsWith('\\') || /^[A-Za-z]:/.test(rel)) return 'absolute path';
  if (rel.split(/[\\/]/).includes('..')) return "contains a '..' segment";
  if (!rel.endsWith('.md')) return 'not a .md file';
  return null;
}

/** Keep each path at its first position (AC-38). */
export function uniquePaths(paths: readonly string[]): string[] {
  return [...new Set(paths)];
}

/**
 * Paths a run collects (AC-37, AC-38, D6): the agent's own paths in saved order,
 * then each enabled linked skill's paths in skill link order; a duplicate keeps
 * its first position. Disabled skills contribute nothing.
 */
export function collectAttachedPaths(
  agentPaths: readonly string[],
  skills: ReadonlyArray<{ enabled: boolean; paths: readonly string[] }>,
): string[] {
  return uniquePaths([...agentPaths, ...skills.filter((s) => s.enabled).flatMap((s) => s.paths)]);
}

/** Run source; only local runs get project context (AC-45, D13). */
export type RunSource = 'local' | 'ci';

/** The paths a run of `source` collects: none for a CI run. */
export function projectContextFor(
  source: RunSource,
  agentPaths: readonly string[],
  skills: ReadonlyArray<{ enabled: boolean; paths: readonly string[] }>,
): string[] {
  if (source === 'ci') return [];
  return collectAttachedPaths(agentPaths, skills);
}

/**
 * SPEC-04 (AC-36): the spec documents of a PR brief — each enabled agent's run
 * paths (its own, then its enabled skills'), in agent order, as a union with
 * duplicates kept at their first position.
 */
export function briefContextPaths(
  agents: ReadonlyArray<{
    agentPaths: readonly string[];
    skills: ReadonlyArray<{ enabled: boolean; paths: readonly string[] }>;
  }>,
): string[] {
  return uniquePaths(agents.flatMap((a) => projectContextFor('local', a.agentPaths, a.skills)));
}

/** Why a PR brief has no spec documents (AC-36): recorded as the `specs` input's reason. */
export const BRIEF_SPECS_MISSING = {
  noneAttached: 'no documents attached to enabled agents',
  cloneMissing: 'repo clone not available',
  noneReadable: 'no attached document could be read',
} as const;

/** A collected path after the read: `text` is null when it was missing, unreadable or too large. */
export interface CollectedDoc {
  path: string;
  text: string | null;
}

export interface BudgetSelection {
  /** Documents to inject, in collection order. */
  docs: ProjectContextDoc[];
  /** One entry per collected path, in collection order (trace `project_context`). */
  entries: ProjectContextEntry[];
}

/**
 * Apply the run's token budget (AC-42, NFR-3, A3). A document costs its wrapped
 * block plus a separator; the heading is paid once. The first readable document
 * that would take the total past `budget`, and every later readable one, is
 * `cut`. Unreadable paths are `missing` with 0 tokens. Entry tokens are the raw
 * document's tokens.
 */
export function selectWithinBudget(
  collected: readonly CollectedDoc[],
  count: (text: string) => number,
  budget: number,
): BudgetSelection {
  const docs: ProjectContextDoc[] = [];
  const entries: ProjectContextEntry[] = [];
  let total = count(`${PROJECT_CONTEXT_HEADING}\n`);
  let cutting = false;
  for (const c of collected) {
    if (c.text === null) {
      entries.push({ path: c.path, tokens: 0, status: 'missing' });
      continue;
    }
    const doc = { path: c.path, text: c.text };
    const tokens = count(c.text);
    if (!cutting) {
      const cost = count(projectContextBlock(doc)) + (docs.length > 0 ? count('\n\n') : 0);
      if (total + cost > budget) {
        cutting = true;
      } else {
        total += cost;
        docs.push(doc);
        entries.push({ path: c.path, tokens, status: 'read' });
        continue;
      }
    }
    entries.push({ path: c.path, tokens, status: 'cut' });
  }
  return { docs, entries };
}

export interface ProjectContextSummary {
  read: number;
  missing: number;
  cut: number;
  /** Raw tokens of the injected documents. */
  tokens: number;
}

export function summarizeProjectContext(entries: readonly ProjectContextEntry[]): ProjectContextSummary {
  const s: ProjectContextSummary = { read: 0, missing: 0, cut: 0, tokens: 0 };
  for (const e of entries) {
    s[e.status]++;
    if (e.status === 'read') s.tokens += e.tokens;
  }
  return s;
}

/** The per-run log record (NFR-4): counts and tokens only, never document text or paths. */
export function projectContextLogLine(summary: ProjectContextSummary) {
  return {
    call: 'project_context' as const,
    read: summary.read,
    missing: summary.missing,
    cut: summary.cut,
    tokens: summary.tokens,
  };
}
