// Pass cache for the deterministic checks (typecheck, tests, lint:arch). Shared by the agents' verify script
// (.claude/agents/scripts/verify.mjs), their finish check (implementer-stop-check.mjs) and checks.mjs here, so one
// green run is not repeated by the next agent or by the PR gate.
//
// Key: package + check + variant + a git tree hash of the package's inputs: its folder plus the folders its path
// aliases read (SCOPES), tracked, modified and untracked files alike, gitignored files and Markdown left out. A
// result is reused only for byte-identical inputs. Only passes are stored, and they expire after TTL_MS (Docker
// availability and dependencies outside the tree can change); a failure always reruns.
// The hash is built in a throw-away index, so the real index is untouched; `git add` still writes blob objects
// into .git/objects, which `git gc` collects.
import { execFileSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { isAbsolute, join } from 'node:path';

/** Folders whose content decides a package's check results (tsconfig/vitest path aliases included). */
export const SCOPES = {
  server: ['server', 'reviewer-core'],
  client: ['client'],
  'reviewer-core': ['reviewer-core', 'server/src/vendor/shared'],
  mcp: ['mcp', 'server/src/vendor/shared'],
  e2e: ['e2e'],
};

export const TTL_MS = 12 * 60 * 60 * 1000;

/**
 * Checks whose pass also proves the asked one. The server's whole suite (`test:full`, integration tests included)
 * covers its unit suite (`test:unit`).
 */
export const IMPLIED_BY = { 'test:unit': ['test:full'] };

/** <git dir>/agent-checks (per worktree). */
export function cacheDir(root) {
  const p = execFileSync('git', ['rev-parse', '--git-path', 'agent-checks'], { cwd: root, encoding: 'utf8' }).trim();
  return isAbsolute(p) ? p : join(root, p);
}

/** Git tree hash of the package's inputs, or null outside a git checkout. */
export function treeKey(root, pkg) {
  const scope = (SCOPES[pkg] ?? [pkg]).filter((d) => existsSync(join(root, d)));
  if (!scope.length) return null;
  const index = join(tmpdir(), `agent-checks-index-${process.pid}-${randomBytes(6).toString('hex')}`);
  const env = { ...process.env, GIT_INDEX_FILE: index };
  try {
    execFileSync('git', ['add', '-A', '--', ...scope, ':(exclude,glob)**/*.md'], { cwd: root, env, stdio: 'pipe' });
    return execFileSync('git', ['write-tree'], { cwd: root, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  } catch {
    return null;
  } finally {
    rmSync(index, { force: true });
    rmSync(`${index}.lock`, { force: true });
  }
}

export const cacheKey = ({ pkg, check, variant = '', tree }) => [pkg, check, variant, tree].join('|');

function entryPath(dir, key) {
  return join(dir, 'cache', `${createHash('sha256').update(key).digest('hex').slice(0, 40)}.json`);
}

/** The stored pass for `key`, or null (missing, expired, unreadable or for another key). */
export function getPass(dir, key, now = Date.now()) {
  try {
    const v = JSON.parse(readFileSync(entryPath(dir, key), 'utf8'));
    return v?.key === key && now - v.at < TTL_MS ? v : null;
  } catch {
    return null;
  }
}

/** Store a pass. Atomic (write + rename), so parallel agents never read half a file. */
export function putPass(dir, key, data = {}, now = Date.now()) {
  const file = entryPath(dir, key);
  mkdirSync(join(dir, 'cache'), { recursive: true });
  const tmp = `${file}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`;
  writeFileSync(tmp, JSON.stringify({ ...data, key, at: now }));
  renameSync(tmp, file);
}

/**
 * A cache bound to one checkout, or null when it cannot work (not a git checkout). Tree hashes are computed once
 * per package and call: create a new cache after files change.
 */
export function openCache(root) {
  let dir;
  try {
    dir = cacheDir(root);
  } catch {
    return null;
  }
  const trees = new Map();
  const tree = (pkg) => {
    if (!trees.has(pkg)) trees.set(pkg, treeKey(root, pkg));
    return trees.get(pkg);
  };
  return {
    dir,
    tree,
    /** Stored pass for this check or one that implies it, or null. */
    get(pkg, check, variant = '') {
      const t = tree(pkg);
      if (!t) return null;
      for (const c of [check, ...(IMPLIED_BY[check] ?? [])]) {
        const hit = getPass(dir, cacheKey({ pkg, check: c, variant: c === check ? variant : '', tree: t }));
        if (hit) return hit;
      }
      return null;
    },
    put(pkg, check, variant = '', data = {}) {
      const t = tree(pkg);
      if (!t) return;
      try {
        putPass(dir, cacheKey({ pkg, check, variant, tree: t }), { pkg, check, variant, tree: t, ...data });
      } catch {
        /* a cache that cannot be written only costs a rerun */
      }
    },
  };
}
