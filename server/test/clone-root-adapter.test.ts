import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdtemp, mkdir, writeFile, symlink, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { FsCloneRoot } from '../src/adapters/clone-root/index.js';

/**
 * FsCloneRoot over a temp clone (SPEC-03 S3, NFR-6): the clone is untrusted, so
 * root symlinks are neither listed nor read, only single root-level names are
 * read, and `maxBytes` is honoured.
 */
describe('FsCloneRoot', () => {
  const fsRoot = new FsCloneRoot();
  let base: string;
  let clone: string;

  beforeAll(async () => {
    base = await mkdtemp(join(tmpdir(), 'dd-clone-root-'));
    clone = join(base, 'clone');
    await mkdir(join(clone, 'src'), { recursive: true });
    await mkdir(join(base, 'outside'), { recursive: true });
    await writeFile(join(base, 'secret.env'), 'API_KEY=leak\n');
    await writeFile(join(base, 'outside/package.json'), '{"name":"outside"}');
    await writeFile(join(clone, 'package.json'), '{"name":"demo"}');
    await writeFile(join(clone, 'Makefile'), 'x'.repeat(200));
    await writeFile(join(clone, 'src/index.ts'), 'export {};\n');
    // Root symlinks: a file escaping the clone, a directory escaping it, and one staying inside.
    await symlink(join(base, 'secret.env'), join(clone, '.env.example'));
    await symlink(join(base, 'outside'), join(clone, 'linked'));
    await symlink('package.json', join(clone, 'alias.json'));
  });

  afterAll(async () => {
    await rm(base, { recursive: true, force: true });
  });

  it('lists regular files and directories only; symlinks at the root are not listed', async () => {
    const entries = await fsRoot.listRoot(clone);
    expect(entries).toEqual([
      { name: 'Makefile', dir: false },
      { name: 'package.json', dir: false },
      { name: 'src', dir: true },
    ]);
  });

  it('never reads a root symlink, even one that points inside the clone', async () => {
    await expect(fsRoot.read(clone, '.env.example', 10_000)).resolves.toBeNull();
    await expect(fsRoot.read(clone, 'alias.json', 10_000)).resolves.toBeNull();
    await expect(fsRoot.read(clone, 'linked', 10_000)).resolves.toBeNull();
  });

  it('reads a root-level file and rejects nested or escaping names', async () => {
    await expect(fsRoot.read(clone, 'package.json', 10_000)).resolves.toBe('{"name":"demo"}');
    await expect(fsRoot.read(clone, 'src/index.ts', 10_000)).resolves.toBeNull();
    await expect(fsRoot.read(clone, '../secret.env', 10_000)).resolves.toBeNull();
    await expect(fsRoot.read(clone, 'linked/package.json', 10_000)).resolves.toBeNull();
    await expect(fsRoot.read(clone, '..', 10_000)).resolves.toBeNull();
    await expect(fsRoot.read(clone, 'src', 10_000)).resolves.toBeNull();
  });

  it('respects maxBytes', async () => {
    await expect(fsRoot.read(clone, 'Makefile', 199)).resolves.toBeNull();
    await expect(fsRoot.read(clone, 'Makefile', 200)).resolves.toBe('x'.repeat(200));
  });

  it('exists is true only for a directory', async () => {
    await expect(fsRoot.exists(clone)).resolves.toBe(true);
    await expect(fsRoot.exists(join(clone, 'package.json'))).resolves.toBe(false);
    await expect(fsRoot.exists(join(base, 'missing'))).resolves.toBe(false);
  });
});
