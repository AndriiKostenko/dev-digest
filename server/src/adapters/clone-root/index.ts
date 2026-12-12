/**
 * clone-root adapter — reads the top level of a repo clone (onboarding: manifests,
 * compose files, `.env.example`, root folders). The clone is untrusted input:
 * root entries that are symlinks are never listed or read, only single root-level
 * names are accepted, and reads go through `readContainedFile`.
 *
 * Which files matter is the caller's rule, so this adapter imports no module.
 */
import { lstat, readdir, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { readContainedFile } from '../../platform/contained-read.js';

/** One entry at the clone root. */
export interface CloneRootEntry {
  name: string;
  /** True for a directory, false for a regular file. */
  dir: boolean;
}

/** Port: the clone-root view the onboarding use cases need. */
export interface CloneRootReader {
  /** True when `root` is an existing directory. */
  exists(root: string): Promise<boolean>;
  /** Regular files and directories at the root, sorted by name; symlinks and other kinds are left out. */
  listRoot(root: string): Promise<CloneRootEntry[]>;
  /**
   * Text of the root-level file `name`, or null when it is missing, a symlink,
   * not a regular file, above `maxBytes`, or `name` is not a single path segment.
   */
  read(root: string, name: string, maxBytes: number): Promise<string | null>;
}

/** A single, plain path segment: no separators, no `.`/`..`, no NUL. */
function isRootName(name: string): boolean {
  return (
    name.length > 0 &&
    name !== '.' &&
    name !== '..' &&
    !name.includes('/') &&
    !name.includes('\\') &&
    !name.includes('\0')
  );
}

export class FsCloneRoot implements CloneRootReader {
  async exists(root: string): Promise<boolean> {
    try {
      return (await stat(root)).isDirectory();
    } catch {
      return false;
    }
  }

  async listRoot(root: string): Promise<CloneRootEntry[]> {
    let entries;
    try {
      entries = await readdir(root, { withFileTypes: true });
    } catch {
      return [];
    }
    const out: CloneRootEntry[] = [];
    for (const e of entries) {
      // Dirent kinds come from lstat semantics: a symlink is never a file or directory here.
      if (e.isSymbolicLink()) continue;
      if (e.isDirectory()) out.push({ name: e.name, dir: true });
      else if (e.isFile()) out.push({ name: e.name, dir: false });
    }
    return out.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  }

  async read(root: string, name: string, maxBytes: number): Promise<string | null> {
    if (!isRootName(name)) return null;
    try {
      const info = await lstat(join(root, name));
      if (!info.isFile()) return null; // symlinks, directories, devices
    } catch {
      return null;
    }
    return readContainedFile(root, name, { maxBytes });
  }
}
