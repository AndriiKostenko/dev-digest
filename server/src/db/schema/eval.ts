import { sql } from 'drizzle-orm';
import {
  pgTable,
  uuid,
  text,
  integer,
  boolean,
  jsonb,
  timestamp,
  doublePrecision,
  index,
  uniqueIndex,
  check,
} from 'drizzle-orm/pg-core';
import { now } from './_shared';
import { workspaces } from './core';
import { pullRequests } from './pulls';
import { findings } from './reviews';
import { agents } from './agents';

// ============================================================ Eval / Conformance / Compose

export const evalCases = pgTable(
  'eval_cases',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    ownerKind: text('owner_kind', { enum: ['skill', 'agent'] }).notNull(),
    ownerId: uuid('owner_id').notNull(),
    name: text('name').notNull(),
    inputDiff: text('input_diff'),
    inputFiles: jsonb('input_files'),
    inputMeta: jsonb('input_meta'),
    expectedOutput: jsonb('expected_output'),
    notes: text('notes'),
    /** Where the case came from: a judged finding, the manual editor, or a curated fixture. */
    source: text('source', { enum: ['finding', 'manual', 'fixture'] }).notNull().default('manual'),
    /** The finding a case was built from (one case per finding); null once the finding is gone. */
    sourceFindingId: uuid('source_finding_id').references(() => findings.id, { onDelete: 'set null' }),
    createdAt: now(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => ({
    // cases of one owner (agent) in a workspace
    ownerIdx: index('eval_cases_ws_owner_idx').on(t.workspaceId, t.ownerKind, t.ownerId),
    sourceFindingUq: uniqueIndex('eval_cases_source_finding_uq').on(t.sourceFindingId),
    sourceCheck: check('eval_cases_source_check', sql`${t.source} in ('finding', 'manual', 'fixture')`),
    ownerKindCheck: check('eval_cases_owner_kind_check', sql`${t.ownerKind} in ('skill', 'agent')`),
  }),
);

export const evalRuns = pgTable(
  'eval_runs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    /** Run start (exposed as `started_at`). */
    ranAt: timestamp('ran_at', { withTimezone: true }).defaultNow().notNull(),
    recall: doublePrecision('recall'),
    precision: doublePrecision('precision'),
    citationAccuracy: doublePrecision('citation_accuracy'),
    durationMs: integer('duration_ms'),
    costUsd: doublePrecision('cost_usd'),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    agentId: uuid('agent_id')
      .notNull()
      .references(() => agents.id, { onDelete: 'cascade' }),
    status: text('status', { enum: ['running', 'completed', 'partial', 'failed'] }).notNull(),
    /** Frozen agent config (model, prompt hash, skills) the run used. */
    config: jsonb('config').notNull(),
    datasetVersion: integer('dataset_version').notNull(),
    datasetHash: text('dataset_hash').notNull(),
    metrics: jsonb('metrics'),
    costComplete: boolean('cost_complete').notNull().default(true),
    progressDone: integer('progress_done').notNull().default(0),
    progressTotal: integer('progress_total').notNull().default(0),
    finishedAt: timestamp('finished_at', { withTimezone: true }),
    error: text('error'),
  },
  (t) => ({
    // run history per agent, newest first
    agentRanIdx: index('eval_runs_agent_ran_idx').on(t.agentId, t.ranAt),
    // dashboard: latest runs per workspace
    wsRanIdx: index('eval_runs_ws_ran_idx').on(t.workspaceId, t.ranAt),
    statusCheck: check(
      'eval_runs_status_check',
      sql`${t.status} in ('running', 'completed', 'partial', 'failed')`,
    ),
  }),
);

/** One row per case of a run; `case_snapshot` is the frozen input the run scored. */
export const evalRunResults = pgTable(
  'eval_run_results',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    runId: uuid('run_id')
      .notNull()
      .references(() => evalRuns.id, { onDelete: 'cascade' }),
    caseId: uuid('case_id').references(() => evalCases.id, { onDelete: 'set null' }),
    position: integer('position').notNull(),
    /** name, diff, meta, expectations at run start. */
    caseSnapshot: jsonb('case_snapshot').notNull(),
    status: text('status', { enum: ['pending', 'scored', 'error'] }).notNull(),
    pass: boolean('pass'),
    findings: jsonb('findings'),
    dropped: jsonb('dropped'),
    expectations: jsonb('expectations'),
    recall: doublePrecision('recall'),
    precision: doublePrecision('precision'),
    invalidCitations: integer('invalid_citations'),
    costUsd: doublePrecision('cost_usd'),
    durationMs: integer('duration_ms'),
    error: text('error'),
  },
  (t) => ({
    runIdx: index('eval_run_results_run_idx').on(t.runId),
    caseIdx: index('eval_run_results_case_idx').on(t.caseId),
    runPositionUq: uniqueIndex('eval_run_results_run_position_uq').on(t.runId, t.position),
    statusCheck: check('eval_run_results_status_check', sql`${t.status} in ('pending', 'scored', 'error')`),
  }),
);

/** Dataset version per agent; bumped in the same transaction as every case write. */
export const evalDatasetVersions = pgTable('eval_dataset_versions', {
  agentId: uuid('agent_id')
    .primaryKey()
    .references(() => agents.id, { onDelete: 'cascade' }),
  workspaceId: uuid('workspace_id')
    .notNull()
    .references(() => workspaces.id, { onDelete: 'cascade' }),
  version: integer('version').notNull().default(0),
});

export const conformanceChecks = pgTable('conformance_checks', {
  id: uuid('id').primaryKey().defaultRandom(),
  prId: uuid('pr_id')
    .notNull()
    .references(() => pullRequests.id, { onDelete: 'cascade' }),
  specId: text('spec_id').notNull(),
  completenessPct: doublePrecision('completeness_pct'),
  items: jsonb('items'),
});

export const composedReviews = pgTable('composed_reviews', {
  id: uuid('id').primaryKey().defaultRandom(),
  prId: uuid('pr_id')
    .notNull()
    .references(() => pullRequests.id, { onDelete: 'cascade' }),
  body: text('body').notNull(),
  verdict: text('verdict'),
  postedAt: timestamp('posted_at', { withTimezone: true }),
  githubReviewId: text('github_review_id'),
});
