import { and, asc, count, desc, eq, inArray, ne, sql } from 'drizzle-orm';
import { z } from 'zod';
import {
  EvalCaseMeta,
  EvalClassifiedFinding,
  EvalDroppedCitation,
  EvalExpectation,
  EvalExpectationOutcome,
  EvalRunConfig,
  EvalRunMetrics,
  EvalRunStatus,
} from '@devdigest/shared';
import type { EvalCase, EvalCaseResult, EvalDashboard, EvalRunDetail, EvalRunSummary } from '@devdigest/shared';import type { DbOrTx } from '../../../db/client.js';
import * as t from '../../../db/schema.js';
import { EVAL_INTERRUPTED_REASON } from '../constants.js';
import type { EvalCaseSnapshot } from '../domain.js';
import type {
  EvalCaseResultWrite,
  EvalRunFinish,
  EvalRunPreparation,
  EvalRunSnapshot,
  EvalRunStart,
} from '../ports.js';
import { getDatasetVersion, listSnapshotSources } from './case.repo.js';
import type { SnapshotSourceCase } from './case.repo.js';
import { lockAgentDataset } from './lock.js';

/**
 * Eval runs (`eval_runs`, one row per run) and their per-case results
 * (`eval_run_results`, one row per snapshot case). jsonb columns are parsed on
 * read with the contract schemas; rows never leave this file.
 */

type RunRow = typeof t.evalRuns.$inferSelect;
type ResultRow = typeof t.evalRunResults.$inferSelect;

const StoredSnapshot = z.object({
  name: z.string(),
  input_diff: z.string(),
  input_meta: EvalCaseMeta.nullable(),
  expectations: z.array(EvalExpectation),
  expectations_invalid: z.literal(true).optional(),
});
const StoredOutcomes = z.array(z.object({ expectation: EvalExpectation, outcome: EvalExpectationOutcome }));
const StoredFindings = z.array(EvalClassifiedFinding);
const StoredDropped = z.array(EvalDroppedCitation);
const StoredMetrics = EvalRunMetrics.nullable();

function parseOr<T>(schema: z.ZodType<T>, value: unknown, fallback: T): T {
  const parsed = schema.safeParse(value);
  return parsed.success ? parsed.data : fallback;
}

/** The config is written only by `startRunWithSnapshot`; a row that does not parse is corrupt. */
function parseConfig(value: unknown): EvalRunConfig {
  return EvalRunConfig.parse(value);
}

/**
 * A run row as its summary, or null when its stored config or status no longer
 * parses. Reads skip such a row (lists omit it, a single read reports it as not
 * found) instead of failing every run with a 500.
 */
export function rowToSummary(row: RunRow): EvalRunSummary | null {
  const config = EvalRunConfig.safeParse(row.config);
  const status = EvalRunStatus.safeParse(row.status);
  if (!config.success || !status.success) return null;
  return summaryOf(row, config.data, status.data);
}

/** Readable summaries of `rows`, in order; unreadable rows are left out. */
export function rowsToSummaries(rows: RunRow[]): EvalRunSummary[] {
  return rows.flatMap((row) => rowToSummary(row) ?? []);
}

function summaryOf(row: RunRow, config: EvalRunConfig, status: EvalRunStatus): EvalRunSummary {
  return {
    id: row.id,
    agent_id: row.agentId,
    agent_name: config.agent_name,
    status,
    started_at: row.ranAt.toISOString(),
    finished_at: row.finishedAt ? row.finishedAt.toISOString() : null,
    agent_version: config.agent_version,
    model: config.model,
    provider: config.provider,
    prompt_sha256: config.prompt_sha256,
    dataset_version: row.datasetVersion,
    dataset_hash: row.datasetHash,
    progress: { done: row.progressDone, total: row.progressTotal },
    metrics: parseOr(StoredMetrics, row.metrics ?? null, null),
    cost_usd: row.costUsd,
    cost_complete: row.costComplete,
    duration_ms: row.durationMs,
    error: row.error,
  };
}

function snapshotOf(row: ResultRow): EvalCaseSnapshot {
  return StoredSnapshot.parse(row.caseSnapshot);
}

function rowToResult(row: ResultRow): EvalCaseResult {
  const snapshot = parseOr(StoredSnapshot, row.caseSnapshot, null);
  return {
    case_id: row.caseId,
    case_name: snapshot?.name ?? '',
    status: row.status === 'scored' ? 'scored' : 'error',
    pass: row.pass,
    expectations: parseOr(StoredOutcomes, row.expectations ?? [], []),
    findings: parseOr(StoredFindings, row.findings ?? [], []),
    dropped: parseOr(StoredDropped, row.dropped ?? [], []),
    recall: row.recall,
    precision: row.precision,
    invalid_citations: row.invalidCitations ?? 0,
    cost_usd: row.costUsd,
    duration_ms: row.durationMs,
    error: row.error,
  };
}

export function toSnapshot({ value: c, expectationsInvalid }: SnapshotSourceCase): EvalCaseSnapshot {
  return {
    name: c.name,
    input_diff: c.input_diff,
    input_meta: c.input_meta ?? null,
    expectations: c.expectations,
    ...(expectationsInvalid ? { expectations_invalid: true as const } : {}),
  };
}

/**
 * Start a run unless one of the agent is active (AC-18, AC-21). One transaction:
 * the agent's dataset lock (`lockAgentDataset`, also taken by every case write)
 * serialises concurrent starts and case writes, so the case snapshot and the
 * dataset version agree; then the active check, the case snapshot, `prepare`
 * (pure), the run row and one `pending` result per case.
 */
export async function startRunWithSnapshot(
  db: DbOrTx,
  workspaceId: string,
  agentId: string,
  prepare: (cases: EvalCase[], datasetVersion: number) => EvalRunPreparation,
): Promise<EvalRunStart> {
  return db.transaction(async (tx) => {
    await lockAgentDataset(tx, agentId);
    const [active] = await tx
      .select({ id: t.evalRuns.id })
      .from(t.evalRuns)
      .where(
        and(
          eq(t.evalRuns.workspaceId, workspaceId),
          eq(t.evalRuns.agentId, agentId),
          eq(t.evalRuns.status, 'running'),
        ),
      )
      .orderBy(desc(t.evalRuns.ranAt))
      .limit(1);
    if (active) return { kind: 'active', id: active.id };

    const sources = await listSnapshotSources(tx, workspaceId, agentId);
    if (sources.length === 0) return { kind: 'empty' };
    const cases = sources.map((s) => s.value);
    const version = await getDatasetVersion(tx, workspaceId, agentId);
    const { config, datasetHash } = prepare(cases, version);

    const [run] = await tx
      .insert(t.evalRuns)
      .values({
        workspaceId,
        agentId,
        status: 'running',
        config,
        datasetVersion: version,
        datasetHash,
        progressDone: 0,
        progressTotal: cases.length,
      })
      .returning();
    await tx.insert(t.evalRunResults).values(
      sources.map((s, position) => ({
        runId: run!.id,
        caseId: s.value.id,
        position,
        caseSnapshot: toSnapshot(s),
        status: 'pending' as const,
      })),
    );
    // The row was just written from a parsed config: a strict read.
    return { kind: 'started', run: summaryOf(run!, config, 'running') };
  });
}

export async function loadSnapshot(db: DbOrTx, runId: string): Promise<EvalRunSnapshot | null> {
  const [run] = await db.select().from(t.evalRuns).where(eq(t.evalRuns.id, runId));
  if (!run) return null;
  const rows = await db
    .select()
    .from(t.evalRunResults)
    .where(eq(t.evalRunResults.runId, runId))
    .orderBy(asc(t.evalRunResults.position));
  return {
    runId: run.id,
    workspaceId: run.workspaceId,
    agentId: run.agentId,
    startedAt: run.ranAt.toISOString(),
    config: parseConfig(run.config),
    cases: rows.map((r) => ({ position: r.position, caseId: r.caseId, snapshot: snapshotOf(r) })),
  };
}

/** The result row first, then `progress_done + 1`, only when a pending row was filled (AC-25). */
export async function saveCaseResult(
  db: DbOrTx,
  runId: string,
  position: number,
  result: EvalCaseResultWrite,
): Promise<void> {
  await db.transaction(async (tx) => {
    const updated = await tx
      .update(t.evalRunResults)
      .set({
        status: result.status,
        pass: result.pass,
        expectations: result.expectations,
        findings: result.findings,
        dropped: result.dropped,
        recall: result.recall,
        precision: result.precision,
        invalidCitations: result.invalid_citations,
        costUsd: result.cost_usd,
        durationMs: result.duration_ms,
        error: result.error,
      })
      .where(
        and(
          eq(t.evalRunResults.runId, runId),
          eq(t.evalRunResults.position, position),
          eq(t.evalRunResults.status, 'pending'),
        ),
      )
      .returning({ id: t.evalRunResults.id });
    if (updated.length === 0) return;
    await tx
      .update(t.evalRuns)
      .set({ progressDone: sql`${t.evalRuns.progressDone} + 1` })
      .where(eq(t.evalRuns.id, runId));
  });
}

/**
 * Metrics, cost and duration first, then the terminal status (AC-26). Both writes
 * are guarded by `status = 'running'`: a run the boot reaper or `failRun` already
 * ended keeps its null metrics after a late finish.
 */
export async function finishRun(db: DbOrTx, runId: string, finish: EvalRunFinish): Promise<void> {
  await db.transaction(async (tx) => {
    const stillRunning = and(eq(t.evalRuns.id, runId), eq(t.evalRuns.status, 'running'));
    const updated = await tx
      .update(t.evalRuns)
      .set({
        metrics: finish.metrics,
        recall: finish.metrics.recall,
        precision: finish.metrics.precision,
        citationAccuracy: finish.metrics.citation_accuracy,
        costUsd: finish.cost_usd,
        costComplete: finish.cost_complete,
        durationMs: finish.duration_ms,
      })
      .where(stillRunning)
      .returning({ id: t.evalRuns.id });
    if (updated.length === 0) return;
    await tx.update(t.evalRuns).set({ status: finish.status, finishedAt: new Date() }).where(stillRunning);
  });
}

export async function failRun(db: DbOrTx, runId: string, error: string): Promise<void> {
  await db
    .update(t.evalRuns)
    .set({ status: 'failed', error, finishedAt: new Date() })
    .where(and(eq(t.evalRuns.id, runId), eq(t.evalRuns.status, 'running')));
}

export async function listRuns(
  db: DbOrTx,
  workspaceId: string,
  agentId: string,
  limit: number,
): Promise<EvalRunSummary[]> {
  const rows = await db
    .select()
    .from(t.evalRuns)
    .where(and(eq(t.evalRuns.workspaceId, workspaceId), eq(t.evalRuns.agentId, agentId)))
    .orderBy(desc(t.evalRuns.ranAt), desc(t.evalRuns.id))
    .limit(limit);
  return rowsToSummaries(rows);
}

/** The run with its config and its finished case results (pending ones are not listed yet). */
export async function getRunDetail(db: DbOrTx, workspaceId: string, runId: string): Promise<EvalRunDetail | null> {
  const [run] = await db
    .select()
    .from(t.evalRuns)
    .where(and(eq(t.evalRuns.workspaceId, workspaceId), eq(t.evalRuns.id, runId)));
  if (!run) return null;
  const summary = rowToSummary(run);
  if (!summary) return null; // unreadable stored config or status: reported as not found, like the lists omit it
  const rows = await db
    .select()
    .from(t.evalRunResults)
    .where(and(eq(t.evalRunResults.runId, runId), ne(t.evalRunResults.status, 'pending')))
    .orderBy(asc(t.evalRunResults.position));
  return { ...summary, config: parseConfig(run.config), results: rows.map(rowToResult) };
}

/** Agents of the workspace with at least one case, their latest run, and the most recent runs (AC-58, AC-59). */
export async function dashboard(db: DbOrTx, workspaceId: string, recentLimit: number): Promise<EvalDashboard> {
  const agentRows = await db
    .select({
      id: t.agents.id,
      name: t.agents.name,
      model: t.agents.model,
      enabled: t.agents.enabled,
      cases: count(t.evalCases.id),
    })
    .from(t.agents)
    .innerJoin(
      t.evalCases,
      and(
        eq(t.evalCases.ownerId, t.agents.id),
        eq(t.evalCases.ownerKind, 'agent'),
        eq(t.evalCases.workspaceId, workspaceId),
      ),
    )
    .where(eq(t.agents.workspaceId, workspaceId))
    .groupBy(t.agents.id, t.agents.name, t.agents.model, t.agents.enabled)
    .orderBy(asc(t.agents.name), asc(t.agents.id));

  const agentIds = agentRows.map((a) => a.id);
  const latest = agentIds.length
    ? await db
        .selectDistinctOn([t.evalRuns.agentId])
        .from(t.evalRuns)
        .where(and(eq(t.evalRuns.workspaceId, workspaceId), inArray(t.evalRuns.agentId, agentIds)))
        .orderBy(t.evalRuns.agentId, desc(t.evalRuns.ranAt), desc(t.evalRuns.id))
    : [];
  const latestByAgent = new Map(rowsToSummaries(latest).map((r) => [r.agent_id, r]));

  const recent = await db
    .select()
    .from(t.evalRuns)
    .where(eq(t.evalRuns.workspaceId, workspaceId))
    .orderBy(desc(t.evalRuns.ranAt), desc(t.evalRuns.id))
    .limit(recentLimit);

  return {
    agents: agentRows.map((a) => ({
      agent_id: a.id,
      name: a.name,
      model: a.model,
      enabled: a.enabled,
      cases_total: Number(a.cases),
      last_run: latestByAgent.get(a.id) ?? null,
    })),
    recent_runs: rowsToSummaries(recent),
  };
}

/** Boot reaper (AC-30): every run still `running` failed with the restart reason. */
export async function reapRunning(db: DbOrTx): Promise<number> {
  const rows = await db
    .update(t.evalRuns)
    .set({ status: 'failed', error: EVAL_INTERRUPTED_REASON, finishedAt: new Date() })
    .where(eq(t.evalRuns.status, 'running'))
    .returning({ id: t.evalRuns.id });
  return rows.length;
}
