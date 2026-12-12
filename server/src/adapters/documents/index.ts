/**
 * documents adapter — finds and reads Markdown documents in a repo clone
 * (Project Context). The clone is untrusted input: symlinked directories are
 * never followed, every file is resolved with `realpath` and must stay inside
 * the clone, and reads go through `readContainedFile`.
 *
 * Which paths are documents is the caller's rule (a predicate), so this adapter
 * imports no module.
 */
import { readdir, realpath, stat } from 'node:fs/promises';
import { dirname, join, resolve, sep } from 'node:path';
import { readContainedFile } from '../../platform/contained-read.js';
import { mapLimit } from '../../platform/map-limit.js';

/** Parallel `realpath` + `stat` calls while listing (NFR-1: 1,000 documents within 2 s). */
const STAT_CONCURRENCY = 32;

/** One listed document. `realPath` + `mtimeMs` + `size` identify its content for caching. */
export interface DocumentEntry {
  /** Repo-relative, `/`-separated. */
  path: string;
  size: number;
  mtimeMs: number;
  realPath: string;
  tooLarge: boolean;
}

export interface DocumentListing {
  /** At most `maxDocs` entries, sorted by path. */
  files: DocumentEntry[];
  /** More than `maxDocs` documents matched. */
  truncated: boolean;
}

export interface DocumentListOptions {
  maxDocs: number;
  /** Files above this size are listed with `tooLarge`. */
  maxBytes: number;
}

/** Port: the filesystem view the project-context use cases need. */
export interface DocumentSource {
  /** True when `root` is an existing directory. */
  rootExists(root: string): Promise<boolean>;
  /** Matching documents in path order; files that resolve outside `root` are left out. */
  list(root: string, matches: (rel: string) => boolean, opts: DocumentListOptions): Promise<DocumentListing>;
  /** The file's text, or null when it is missing, outside `root`, not a file or above `maxBytes`. */
  read(root: string, rel: string, maxBytes: number): Promise<string | null>;
  /**
   * True when `rel` resolves (after symlinks) inside `root`. A path that does not
   * exist yet is judged by its deepest existing ancestor.
   */
  resolvesInside(root: string, rel: string): Promise<boolean>;
}

function isInside(realRoot: string, real: string): boolean {
  return real !== realRoot && real.startsWith(realRoot.endsWith(sep) ? realRoot : realRoot + sep);
}

export class FsDocumentSource implements DocumentSource {
  async rootExists(root: string): Promise<boolean> {
    try {
      return (await stat(root)).isDirectory();
    } catch {
      return false;
    }
  }

  async list(
    root: string,
    matches: (rel: string) => boolean,
    opts: DocumentListOptions,
  ): Promise<DocumentListing> {
    const realRoot = await realpath(root);
    const candidates: string[] = [];
    await this.walk(realRoot, '', matches, candidates);
    // Plain code-unit order, so the first `maxDocs` are stable across platforms.
    candidates.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));

    // Stat in chunks so a huge clone is not fully stat'ed once `maxDocs` + 1 entries are found.
    const files: DocumentEntry[] = [];
    const chunk = Math.max(opts.maxDocs + 1, STAT_CONCURRENCY);
    for (let start = 0; start < candidates.length; start += chunk) {
      const batch = candidates.slice(start, start + chunk);
      const entries = await mapLimit(batch, STAT_CONCURRENCY, (rel) => this.entry(realRoot, rel, opts.maxBytes));
      for (const entry of entries) {
        if (!entry) continue;
        if (files.length === opts.maxDocs) return { files, truncated: true };
        files.push(entry);
      }
    }
    return { files, truncated: false };
  }

  read(root: string, rel: string, maxBytes: number): Promise<string | null> {
    return readContainedFile(root, rel, { maxBytes });
  }

  async resolvesInside(root: string, rel: string): Promise<boolean> {
    try {
      const realRoot = await realpath(root);
      let target = resolve(realRoot, rel);
      // Walk up to the deepest existing ancestor; its real path decides.
      for (;;) {
        try {
          return isInside(realRoot, await realpath(target));
        } catch {
          const parent = dirname(target);
          if (parent === target) return false;
          target = parent;
          if (target === realRoot) return true;
        }
      }
    } catch {
      return false;
    }
  }

  /** Collect matching file paths. Skips `.git`; symlinked directories are not followed. */
  private async walk(
    realRoot: string,
    relDir: string,
    matches: (rel: string) => boolean,
    acc: string[],
  ): Promise<void> {
    let entries;
    try {
      entries = await readdir(relDir ? join(realRoot, relDir) : realRoot, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      const rel = relDir ? `${relDir}/${e.name}` : e.name;
      if (e.isDirectory()) {
        if (e.name === '.git') continue;
        await this.walk(realRoot, rel, matches, acc);
      } else if ((e.isFile() || e.isSymbolicLink()) && matches(rel)) {
        acc.push(rel);
      }
    }
  }

  /** Stat one candidate after a containment check; null when it escapes the clone or is not a file. */
  private async entry(realRoot: string, rel: string, maxBytes: number): Promise<DocumentEntry | null> {
    try {
      const real = await realpath(join(realRoot, rel));
      if (!isInside(realRoot, real)) return null;
      const info = await stat(real);
      if (!info.isFile()) return null;
      return {
        path: rel,
        size: info.size,
        mtimeMs: info.mtimeMs,
        realPath: real,
        tooLarge: info.size > maxBytes,
      };
    } catch {
      return null;
    }
  }
}
