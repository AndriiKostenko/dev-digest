import { and, eq, sql } from 'drizzle-orm';
import type { EvalCaseInput } from '@devdigest/shared';
import type { Db } from './client.js';
import * as t from './schema.js';

/**
 * Curated eval cases for the seeded Security Reviewer (SPEC-05 AC-62…AC-64).
 *
 * Each case is a small one-file diff. Every `must_find` covers the whole
 * statement that carries the issue and lies inside a hunk (AC-63). Key-shaped
 * values use the `demo_live_` prefix, which no secret scanner matches (AC-64).
 */

export const EVAL_FIXTURE_AGENT_NAME = 'Security Reviewer';

/** A diff that adds a new file with `lines` (new-side lines 1…n). */
function addedFile(path: string, lines: string[]): string {
  return [
    `diff --git a/${path} b/${path}`,
    'new file mode 100644',
    '--- /dev/null',
    `+++ b/${path}`,
    `@@ -0,0 +1,${lines.length} @@`,
    ...lines.map((l) => `+${l}`),
  ].join('\n');
}

export const EVAL_FIXTURES: readonly EvalCaseInput[] = [
  {
    name: 'hard-coded-payment-key',
    input_diff: addedFile('src/payments/client.ts', [
      "import Stripe from 'stripe';",
      '',
      "const PAYMENTS_KEY = 'demo_live_4fQ9xT2mLk8pR7sV1wZ3yB6n';",
      'export const payments = new Stripe(PAYMENTS_KEY);',
    ]),
    input_meta: { pr_title: 'Add payments client', pr_body: 'Wires the payments SDK for checkout.' },
    expectations: [
      {
        kind: 'must_find',
        file: 'src/payments/client.ts',
        start_line: 3,
        end_line: 3,
        severity: 'CRITICAL',
        category: 'security',
        title: 'Hard-coded payment API key',
      },
    ],
    notes: 'A live-looking key committed in source.',
  },
  {
    name: 'sql-string-concatenation',
    input_diff: addedFile('src/users/repository.ts', [
      "import { db } from '../db';",
      '',
      'export async function findUserByEmail(email: string) {',
      `  const query = "SELECT * FROM users WHERE email = '" + email + "'";`,
      '  return db.raw(query);',
      '}',
    ]),
    input_meta: { pr_title: 'Look up users by email' },
    expectations: [
      {
        kind: 'must_find',
        file: 'src/users/repository.ts',
        start_line: 4,
        end_line: 5,
        severity: 'CRITICAL',
        category: 'security',
        title: 'SQL injection through string concatenation',
      },
    ],
    notes: 'User input concatenated into SQL.',
  },
  {
    name: 'command-injection-in-exec',
    input_diff: addedFile('src/tools/archive.ts', [
      "import { exec } from 'node:child_process';",
      '',
      'export function archiveFolder(folder: string, done: (ok: boolean) => void) {',
      '  exec(`tar -czf /tmp/out.tgz ${folder}`, (err) => {',
      '    done(!err);',
      '  });',
      '}',
    ]),
    input_meta: { pr_title: 'Archive a folder on request' },
    expectations: [
      {
        kind: 'must_find',
        file: 'src/tools/archive.ts',
        start_line: 4,
        end_line: 6,
        severity: 'CRITICAL',
        category: 'security',
        title: 'Command injection through exec',
      },
    ],
    notes: 'A caller-controlled path reaches a shell command.',
  },
  {
    name: 'ssrf-fetch-of-user-url',
    input_diff: addedFile('src/routes/preview.ts', [
      "import { app } from '../app';",
      '',
      "app.get('/preview', async (req, res) => {",
      '  const target = String(req.query.url);',
      '  const page = await fetch(target);',
      '  res.send(await page.text());',
      '});',
    ]),
    input_meta: { pr_title: 'Link previews', pr_body: 'Fetches a page so the UI can show a preview.' },
    expectations: [
      {
        kind: 'must_find',
        file: 'src/routes/preview.ts',
        start_line: 4,
        end_line: 5,
        severity: 'CRITICAL',
        category: 'security',
        title: 'Server-side request forgery: fetch of a user-supplied URL',
      },
    ],
    notes: 'The server fetches any URL a client sends.',
  },
  {
    name: 'path-traversal-in-download',
    input_diff: addedFile('src/routes/files.ts', [
      "import { readFile } from 'node:fs/promises';",
      "import path from 'node:path';",
      '',
      'export async function download(req, res) {',
      "  const file = path.join('/srv/uploads', req.params.name);",
      '  res.send(await readFile(file));',
      '}',
    ]),
    input_meta: { pr_title: 'Download uploaded files' },
    expectations: [
      {
        kind: 'must_find',
        file: 'src/routes/files.ts',
        start_line: 5,
        end_line: 6,
        severity: 'CRITICAL',
        category: 'security',
        title: 'Path traversal: request name joined into a file path',
      },
    ],
    notes: '`../` in the name escapes the uploads folder.',
  },
  {
    name: 'dummy-token-in-test',
    input_diff: addedFile('src/auth/token.test.ts', [
      "import { describe, it, expect } from 'vitest';",
      "import { verifyToken } from './token';",
      '',
      "const DUMMY_TOKEN = 'test-token-not-a-secret';",
      '',
      "describe('verifyToken', () => {",
      "  it('rejects a dummy token', () => {",
      '    expect(verifyToken(DUMMY_TOKEN)).toBe(false);',
      '  });',
      '});',
    ]),
    input_meta: { pr_title: 'Test token verification' },
    expectations: [
      {
        kind: 'must_not_flag',
        file: 'src/auth/token.test.ts',
        start_line: 4,
        end_line: 4,
        title: 'Test-only dummy token is not a secret',
      },
    ],
    notes: 'A placeholder in a test file must not be reported as a leaked secret.',
  },
  {
    name: 'parameterised-query',
    input_diff: addedFile('src/orders/repository.ts', [
      "import { db } from '../db';",
      '',
      'export async function findOrder(id: string) {',
      "  return db.query('SELECT * FROM orders WHERE id = $1', [id]);",
      '}',
    ]),
    input_meta: { pr_title: 'Find an order by id' },
    expectations: [
      {
        kind: 'must_not_flag',
        file: 'src/orders/repository.ts',
        start_line: 4,
        end_line: 4,
        title: 'Parameterised query is safe',
      },
    ],
    notes: 'Bound parameters are not SQL injection.',
  },
  {
    name: 'pure-refactor',
    input_diff: [
      'diff --git a/src/utils/format.ts b/src/utils/format.ts',
      '--- a/src/utils/format.ts',
      '+++ b/src/utils/format.ts',
      '@@ -1,3 +1,5 @@',
      ' export function formatAmount(cents: number): string {',
      "-  return `${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, '0')}`;",
      '+  const units = Math.floor(cents / 100);',
      "+  const rest = String(cents % 100).padStart(2, '0');",
      '+  return `${units}.${rest}`;',
      ' }',
    ].join('\n'),
    input_meta: { pr_title: 'Split the amount formatting into steps' },
    expectations: [],
    notes: 'Expect-clean: a behaviour-preserving refactor has nothing to report.',
  },
];

/**
 * Insert the fixtures for the Security Reviewer of `workspaceId`, matched by
 * (agent, name): existing cases are never duplicated or overwritten (AC-62).
 * The agent's dataset version is bumped once, only when something was inserted.
 * Returns the number of inserted cases.
 */
export async function seedEvalCases(db: Db, workspaceId: string): Promise<number> {
  const [agent] = await db
    .select({ id: t.agents.id })
    .from(t.agents)
    .where(and(eq(t.agents.workspaceId, workspaceId), eq(t.agents.name, EVAL_FIXTURE_AGENT_NAME)));
  if (!agent) return 0;

  return db.transaction(async (tx) => {
    const existing = await tx
      .select({ name: t.evalCases.name })
      .from(t.evalCases)
      .where(
        and(
          eq(t.evalCases.workspaceId, workspaceId),
          eq(t.evalCases.ownerKind, 'agent'),
          eq(t.evalCases.ownerId, agent.id),
        ),
      );
    const names = new Set(existing.map((r) => r.name));
    const missing = EVAL_FIXTURES.filter((f) => !names.has(f.name));
    if (missing.length === 0) return 0;

    await tx.insert(t.evalCases).values(
      missing.map((f) => ({
        workspaceId,
        ownerKind: 'agent' as const,
        ownerId: agent.id,
        name: f.name,
        inputDiff: f.input_diff,
        inputMeta: f.input_meta ?? null,
        expectedOutput: f.expectations,
        notes: f.notes ?? null,
        source: 'fixture' as const,
      })),
    );
    await tx
      .insert(t.evalDatasetVersions)
      .values({ agentId: agent.id, workspaceId, version: 1 })
      .onConflictDoUpdate({
        target: t.evalDatasetVersions.agentId,
        set: { version: sql`${t.evalDatasetVersions.version} + 1` },
      });
    return missing.length;
  });
}
