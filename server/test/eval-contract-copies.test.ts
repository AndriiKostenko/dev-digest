import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/** V6 (AC-67): the eval contracts exist twice and must stay byte-identical. */

const here = dirname(fileURLToPath(import.meta.url));
const SERVER_COPY = resolve(here, '../src/vendor/shared/contracts/eval.ts');
const CLIENT_COPY = resolve(here, '../../client/src/vendor/shared/contracts/eval.ts');
const SPEC = resolve(here, '../../docs/specs/SPEC-05-eval-pipeline.md');

describe('eval contract copies (V6)', () => {
  it('server and client contracts/eval.ts are byte-equal', () => {
    const server = readFileSync(SERVER_COPY);
    const client = readFileSync(CLIENT_COPY);
    expect(server.length).toBeGreaterThan(0);
    expect(server.equals(client)).toBe(true);
  });

  it('the SPEC-05 spec this pipeline implements exists', () => {
    expect(existsSync(SPEC)).toBe(true);
  });
});
