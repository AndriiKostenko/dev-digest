import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdtemp, mkdir, writeFile, symlink, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { FsDocumentSource } from '../src/adapters/documents/index.js';
import { DEFAULT_CONTEXT_GLOBS, makeDocMatcher } from '../src/modules/project-context/domain.js';

/** FsDocumentSource over a temp clone: containment, `.git`, dot-folders, size flag, truncation (AC-2, AC-5, AC-7, AC-9). */
describe('FsDocumentSource', () => {
  const src = new FsDocumentSource();
  const matches = makeDocMatcher(DEFAULT_CONTEXT_GLOBS);
  const opts = { maxDocs: 1000, maxBytes: 100 };
  let base: string;
  let clone: string;

  beforeAll(async () => {
    base = await mkdtemp(join(tmpdir(), 'dd-docs-'));
    clone = join(base, 'clone');
    for (const d of ['docs/specs', '.devdigest/specs', '.git/docs', 'insights', 'src']) {
      await mkdir(join(clone, d), { recursive: true });
    }
    await mkdir(join(base, 'outside/docs'), { recursive: true });
    await writeFile(join(base, 'secret.md'), '# secret\n');
    await writeFile(join(base, 'outside/docs/leak.md'), '# leak\n');
    await writeFile(join(clone, 'docs/a.md'), '# a\n');
    await writeFile(join(clone, 'docs/specs/b.md'), '# b\n');
    await writeFile(join(clone, '.devdigest/specs/c.md'), '# c\n');
    await writeFile(join(clone, '.git/docs/x.md'), '# git\n');
    await writeFile(join(clone, 'insights/big.md'), 'x'.repeat(101));
    await writeFile(join(clone, 'docs/readme.txt'), 'not md');
    await writeFile(join(clone, 'src/docs.md'), 'not under a docs folder');
    // Escapes: a symlinked file and a symlinked directory pointing out of the clone.
    await symlink(join(base, 'secret.md'), join(clone, 'docs/evil.md'));
    await symlink(join(base, 'outside'), join(clone, 'linked'));
    // A symlink that stays inside the clone is fine.
    await symlink('a.md', join(clone, 'docs/alias.md'));
  });

  afterAll(async () => {
    await rm(base, { recursive: true, force: true });
  });

  it('lists matching documents in path order, skipping .git and escapes', async () => {
    const { files, truncated } = await src.list(clone, matches, opts);
    expect(files.map((f) => f.path)).toEqual([
      '.devdigest/specs/c.md',
      'docs/a.md',
      'docs/alias.md',
      'docs/specs/b.md',
      'insights/big.md',
    ]);
    expect(truncated).toBe(false);
  });

  it('flags files above maxBytes as too large', async () => {
    const { files } = await src.list(clone, matches, opts);
    const big = files.find((f) => f.path === 'insights/big.md')!;
    expect(big.tooLarge).toBe(true);
    expect(big.size).toBe(101);
    expect(files.find((f) => f.path === 'docs/a.md')!.tooLarge).toBe(false);
  });

  it('truncates at maxDocs and reports it', async () => {
    const exact = await src.list(clone, matches, { ...opts, maxDocs: 5 });
    expect(exact.files).toHaveLength(5);
    expect(exact.truncated).toBe(false);
    const cut = await src.list(clone, matches, { ...opts, maxDocs: 2 });
    expect(cut.files.map((f) => f.path)).toEqual(['.devdigest/specs/c.md', 'docs/a.md']);
    expect(cut.truncated).toBe(true);
  });

  it('reads inside files and refuses escapes and too-large files', async () => {
    expect(await src.read(clone, 'docs/a.md', 100)).toBe('# a\n');
    expect(await src.read(clone, 'docs/evil.md', 100)).toBeNull();
    expect(await src.read(clone, 'linked/docs/leak.md', 100)).toBeNull();
    expect(await src.read(clone, 'insights/big.md', 100)).toBeNull();
    expect(await src.read(clone, 'docs/none.md', 100)).toBeNull();
  });

  it('decides containment after symlinks, also for paths that do not exist', async () => {
    expect(await src.resolvesInside(clone, 'docs/a.md')).toBe(true);
    expect(await src.resolvesInside(clone, 'docs/not-yet.md')).toBe(true);
    expect(await src.resolvesInside(clone, 'newdir/deeper/x.md')).toBe(true);
    expect(await src.resolvesInside(clone, 'docs/evil.md')).toBe(false);
    expect(await src.resolvesInside(clone, 'linked/docs/leak.md')).toBe(false);
    expect(await src.resolvesInside(clone, 'linked/docs/new.md')).toBe(false);
  });

  it('reports whether the clone root exists', async () => {
    expect(await src.rootExists(clone)).toBe(true);
    expect(await src.rootExists(join(base, 'nope'))).toBe(false);
    expect(await src.rootExists(join(clone, 'docs/a.md'))).toBe(false);
  });
});
