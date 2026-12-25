import { and, asc, count, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { EvalCaseMeta, EvalCaseSource as EvalCaseSourceSchema, EvalExpectation } from '@devdigest/shared';
import type { EvalCase, EvalCaseInput, EvalCaseSource } from '@devdigest/shared';
import type { DbOrTx } from '../../../db/client.js';
import * as t from '../../../db/schema.js';
import { AppError, NotFoundError, ValidationError } from '../../../platform/errors.js';
import { lockAgentDataset } from './lock.js';

/**
 * Eval cases (`eval_cases`, owner_kind = 'agent') and the per-agent dataset
 * version (`eval_dataset_versions`). Every write takes the agent's dataset lock
 * (`lockAgentDataset`) and bumps the version in the same transaction. jsonb
 * columns are parsed on read; rows never leave this file.
 */

type CaseRow = typeof t.evalCases.$inferSelect;

const UNIQUE_VIOLATION = '23505';
const SOURCE_FINDING_UNIQUE = 'eval_cases_source_finding_uq';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const StoredExpectations = z.array(EvalExpectation);
const StoredMeta = EvalCaseMeta.nullable();
const StoredSource = EvalCaseSourceSchema.catch('manual');

function pgError(err: unknown): { code?: string; constraint?: string } {
  const e = err as { code?: unknown; constraint_name?: unknown; cause?: unknown } | null;
  const inner = (e?.cause ?? e) as { code?: unknown; constraint_name?: unknown } | null;
  const code = inner?.code ?? e?.code;
  const constraint = inner?.constraint_name ?? e?.constraint_name;
  return {
    code: typeof code === 'string' ? code : undefined,
    constraint: typeof constraint === 'string' ? constraint : undefined,
  };
}

/** Stored expectations, or null when the stored value no longer parses (the case is invalid). */
export function parseExpectations(value: unknown): EvalExpectation[] | null {
  const parsed = StoredExpectations.safeParse(value ?? []);
  return parsed.success ? parsed.data : null;
}

/** A case as a run snapshot reads it: `expectationsInvalid` when its stored expectations do not parse. */
export interface SnapshotSourceCase {
  value: EvalCase;
  expectationsInvalid: boolean;
}

export function rowToSnapshotSource(row: CaseRow): SnapshotSourceCase {
  return { value: rowToCase(row), expectationsInvalid: parseExpectations(row.expectedOutput) === null };
}

export function parseMeta(value: unknown): EvalCaseMeta | null {
  const parsed = StoredMeta.safeParse(value ?? null);
  return parsed.success ? parsed.data : null;
}

export function rowToCase(row: CaseRow): EvalCase {
  return {
    id: row.id,
    agent_id: row.ownerId,
    name: row.name,
    input_diff: row.inputDiff ?? '',
    input_meta: parseMeta(row.inputMeta),
    // Invalid stored expectations read as none so the list still loads; a run errors that case instead.
    expectations: parseExpectations(row.expectedOutput) ?? [],
    notes: row.notes,
    source_finding_id: row.sourceFindingId,
    source: StoredSource.parse(row.source),
    created_at: row.createdAt.toISOString(),
    updated_at: row.updatedAt.toISOString(),
  };
}

function caseScope(workspaceId: string) {
  return and(eq(t.evalCases.workspaceId, workspaceId), eq(t.evalCases.ownerKind, 'agent'));
}

function selectAgentCases(db: DbOrTx, workspaceId: string, agentId: string) {
  return db
    .select()
    .from(t.evalCases)
    .where(and(caseScope(workspaceId), eq(t.evalCases.ownerId, agentId)))
    .orderBy(asc(t.evalCases.createdAt), asc(t.evalCases.id));
}

/** Cases of one agent in creation order (the run order of a snapshot). */
export async function listCases(db: DbOrTx, workspaceId: string, agentId: string): Promise<EvalCase[]> {
  const rows = await selectAgentCases(db, workspaceId, agentId);
  return rows.map(rowToCase);
}

/** `listCases` for a run snapshot: each case also says whether its stored expectations are invalid. */
export async function listSnapshotSources(
  db: DbOrTx,
  workspaceId: string,
  agentId: string,
): Promise<SnapshotSourceCase[]> {
  const rows = await selectAgentCases(db, workspaceId, agentId);
  return rows.map(rowToSnapshotSource);
}

export async function countCases(db: DbOrTx, workspaceId: string, agentId: string): Promise<number> {
  const [row] = await db
    .select({ n: count() })
    .from(t.evalCases)
    .where(and(caseScope(workspaceId), eq(t.evalCases.ownerId, agentId)));
  return Number(row?.n ?? 0);
}

export async function getCase(db: DbOrTx, workspaceId: string, caseId: string): Promise<EvalCase | null> {
  const [row] = await db
    .select()
    .from(t.evalCases)
    .where(and(caseScope(workspaceId), eq(t.evalCases.id, caseId)));
  return row ? rowToCase(row) : null;
}

/** `version + 1` for the agent, creating the row at 1. */
export async function bumpDatasetVersion(db: DbOrTx, workspaceId: string, agentId: string): Promise<void> {
  await db
    .insert(t.evalDatasetVersions)
    .values({ agentId, workspaceId, version: 1 })
    .onConflictDoUpdate({
      target: t.evalDatasetVersions.agentId,
      set: { version: sql`${t.evalDatasetVersions.version} + 1` },
    });
}

export async function getDatasetVersion(db: DbOrTx, workspaceId: string, agentId: string): Promise<number> {
  const [row] = await db
    .select({ version: t.evalDatasetVersions.version })
    .from(t.evalDatasetVersions)
    .where(and(eq(t.evalDatasetVersions.workspaceId, workspaceId), eq(t.evalDatasetVersions.agentId, agentId)));
  return row?.version ?? 0;
}

/** The source finding must be a finding of this workspace (findings carry it through their review). */
async function assertSourceFinding(db: DbOrTx, workspaceId: string, findingId: string): Promise<void> {
  if (!UUID_RE.test(findingId)) throw new ValidationError('source_finding_id is not a finding id');
  const [row] = await db
    .select({ id: t.findings.id })
    .from(t.findings)
    .innerJoin(t.reviews, eq(t.reviews.id, t.findings.reviewId))
    .where(and(eq(t.findings.id, findingId), eq(t.reviews.workspaceId, workspaceId)));
  if (!row) throw new ValidationError('source_finding_id does not name a finding of this workspace');
}

export async function createCase(
  db: DbOrTx,
  workspaceId: string,
  agentId: string,
  input: EvalCaseInput,
  source: EvalCaseSource,
): Promise<EvalCase> {
  try {
    return await db.transaction(async (tx) => {
      await lockAgentDataset(tx, agentId);
      const [agent] = await tx
        .select({ id: t.agents.id })
        .from(t.agents)
        .where(and(eq(t.agents.id, agentId), eq(t.agents.workspaceId, workspaceId)));
      if (!agent) throw new NotFoundError('Agent not found');
      const sourceFindingId = input.source_finding_id ?? null;
      if (sourceFindingId) await assertSourceFinding(tx, workspaceId, sourceFindingId);

      const [row] = await tx
        .insert(t.evalCases)
        .values({
          workspaceId,
          ownerKind: 'agent',
          ownerId: agentId,
          name: input.name,
          inputDiff: input.input_diff,
          inputMeta: input.input_meta ?? null,
          expectedOutput: input.expectations,
          notes: input.notes ?? null,
          source,
          sourceFindingId,
        })
        .returning();
      await bumpDatasetVersion(tx, workspaceId, agentId);
      return rowToCase(row!);
    });
  } catch (err) {
    const { code, constraint } = pgError(err);
    if (code === UNIQUE_VIOLATION && (constraint === undefined || constraint === SOURCE_FINDING_UNIQUE)) {
      throw new AppError('eval_case_duplicate_source', 'An eval case from this finding already exists');
    }
    throw err;
  }
}

/**
 * The owner agent of a case of this workspace, after taking that agent's dataset
 * lock (the owner never changes, so reading it before the lock is safe); null
 * when the case does not exist.
 */
async function lockCaseOwner(tx: DbOrTx, workspaceId: string, caseId: string): Promise<string | null> {
  const [owner] = await tx
    .select({ agentId: t.evalCases.ownerId })
    .from(t.evalCases)
    .where(and(caseScope(workspaceId), eq(t.evalCases.id, caseId)));
  if (!owner) return null;
  await lockAgentDataset(tx, owner.agentId);
  return owner.agentId;
}

export async function updateCase(
  db: DbOrTx,
  workspaceId: string,
  caseId: string,
  input: EvalCaseInput,
): Promise<EvalCase | null> {
  return db.transaction(async (tx) => {
    const agentId = await lockCaseOwner(tx, workspaceId, caseId);
    if (!agentId) return null;
    const [row] = await tx
      .update(t.evalCases)
      .set({
        name: input.name,
        inputDiff: input.input_diff,
        inputMeta: input.input_meta ?? null,
        expectedOutput: input.expectations,
        notes: input.notes ?? null,
        updatedAt: new Date(),
      })
      .where(and(caseScope(workspaceId), eq(t.evalCases.id, caseId)))
      .returning();
    if (!row) return null;
    await bumpDatasetVersion(tx, workspaceId, agentId);
    return rowToCase(row);
  });
}

export async function deleteCase(db: DbOrTx, workspaceId: string, caseId: string): Promise<boolean> {
  return db.transaction(async (tx) => {
    const agentId = await lockCaseOwner(tx, workspaceId, caseId);
    if (!agentId) return false;
    const [row] = await tx
      .delete(t.evalCases)
      .where(and(caseScope(workspaceId), eq(t.evalCases.id, caseId)))
      .returning({ ownerId: t.evalCases.ownerId });
    if (!row) return false;
    await bumpDatasetVersion(tx, workspaceId, agentId);
    return true;
  });
}
