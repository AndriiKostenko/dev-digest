import type {
  EvalCase,
  EvalCaseInput,
  EvalCaseResultStatus,
  EvalClassifiedFinding,
  EvalCaseSource,
  EvalDashboard,
  EvalDroppedCitation,
  EvalExpectation,
  EvalExpectationOutcome,
  EvalRunConfig,
  EvalRunDetail,
  EvalRunMetrics,
  EvalRunSummary,
  LLMProvider,
  Provider,
} from '@devdigest/shared';
import type {
  EvalAgentConfig,
  EvalCaseSnapshot,
  EvalDraftFinding,
  EvalFinishedStatus,
  EvalSkillInput,
} from './domain.js';

/** Application ring: what the eval use cases need from storage, in contract and domain types. */

/** An agent as an eval run captures it at start: config, enabled linked skills and their prompt blocks. */
export interface EvalAgentRun {
  config: EvalAgentConfig;
  /** Enabled linked skills in prompt order (hashed into the config snapshot). */
  skills: EvalSkillInput[];
  /** The rendered skill blocks the engine puts into the system message, same order. */
  skillBlocks: string[];
}

/** Reads agents of the workspace (built in `module.ts` from the agents repository and skills module). */
export interface EvalAgentSource {
  exists(workspaceId: string, agentId: string): Promise<boolean>;
  /** Null when the agent is not in the workspace. */
  load(workspaceId: string, agentId: string): Promise<EvalAgentRun | null>;
}

/** Resolves the agent's provider; throws `ConfigError` when its key is missing (AC-22). */
export type EvalLlmFactory = (provider: Provider) => Promise<LLMProvider>;

/** Structured log sink (Fastify's logger satisfies it). */
export interface EvalLogger {
  info(obj: object, msg: string): void;
  warn(obj: object, msg: string): void;
}

/** Everything a case draft is built from (AC-3…AC-9); nulls are the 422 reasons the service names. */
export interface EvalFindingSource {
  finding: EvalDraftFinding;
  /** The review's agent; null for a summary review or a deleted agent (AC-7). */
  agent: { id: string; name: string } | null;
  prTitle: string;
  prBody: string | null;
  /** The stored patch of the finding's file; null when missing (binary, truncated, never synced). */
  filePatch: string | null;
  /** A case already built from this finding (AC-9). */
  existingCaseId: string | null;
}

/** What a run start computes from the cases it froze (pure, called inside the start transaction). */
export interface EvalRunPreparation {
  config: EvalRunConfig;
  datasetHash: string;
}

export type EvalRunStart =
  | { kind: 'started'; run: EvalRunSummary }
  | { kind: 'active'; id: string }
  | { kind: 'empty' };

/** One frozen case of a run, in run order. */
export interface EvalSnapshotCase {
  position: number;
  /** null once the source case was deleted. */
  caseId: string | null;
  snapshot: EvalCaseSnapshot;
}

/** The only input of a run's execution (AC-19). */
export interface EvalRunSnapshot {
  runId: string;
  workspaceId: string;
  agentId: string;
  startedAt: string;
  config: EvalRunConfig;
  cases: EvalSnapshotCase[];
}

/** A finished case of a run (AC-25). */
export interface EvalCaseResultWrite {
  status: EvalCaseResultStatus;
  pass: boolean | null;
  expectations: { expectation: EvalExpectation; outcome: EvalExpectationOutcome }[];
  findings: EvalClassifiedFinding[];
  dropped: EvalDroppedCitation[];
  recall: number | null;
  precision: number | null;
  invalid_citations: number;
  cost_usd: number | null;
  duration_ms: number | null;
  error: string | null;
}

/** The end of a run (AC-26): metrics, cost and duration are stored before the status. */
export interface EvalRunFinish {
  metrics: EvalRunMetrics;
  cost_usd: number | null;
  cost_complete: boolean;
  duration_ms: number;
  status: EvalFinishedStatus;
}

export interface EvalRepository {
  // ---- cases (workspace-scoped; every write bumps the agent's dataset version in the same transaction)
  listCases(workspaceId: string, agentId: string): Promise<EvalCase[]>;
  countCases(workspaceId: string, agentId: string): Promise<number>;
  getCase(workspaceId: string, caseId: string): Promise<EvalCase | null>;
  /** Throws `AppError('eval_case_duplicate_source')` when a case from the same finding exists. */
  createCase(workspaceId: string, agentId: string, input: EvalCaseInput, source: EvalCaseSource): Promise<EvalCase>;
  /** Updates name, diff, meta, expectations and notes; source and source finding stay. Null when not found. */
  updateCase(workspaceId: string, caseId: string, input: EvalCaseInput): Promise<EvalCase | null>;
  /** False when not found. Past run snapshots and results stay (AC-16). */
  deleteCase(workspaceId: string, caseId: string): Promise<boolean>;

  // ---- draft source
  findDraftSource(workspaceId: string, findingId: string): Promise<EvalFindingSource | null>;

  // ---- runs
  /**
   * One transaction under a per-agent advisory lock (AC-18, AC-21): an active run
   * → `active`; no cases → `empty`; else freeze the cases, call `prepare`, insert
   * the `running` run and one `pending` result per case.
   */
  startRunWithSnapshot(
    workspaceId: string,
    agentId: string,
    prepare: (cases: EvalCase[], datasetVersion: number) => EvalRunPreparation,
  ): Promise<EvalRunStart>;
  /** Run-internal (the id comes from `startRunWithSnapshot`); null when the run is gone. */
  loadSnapshot(runId: string): Promise<EvalRunSnapshot | null>;
  /** Stores the case result, then increments the run's progress (AC-25). */
  saveCaseResult(runId: string, position: number, result: EvalCaseResultWrite): Promise<void>;
  /** Stores metrics, cost and duration, then the terminal status (AC-26). */
  finishRun(runId: string, finish: EvalRunFinish): Promise<void>;
  failRun(runId: string, error: string): Promise<void>;
  /** Newest first. */
  listRuns(workspaceId: string, agentId: string, limit: number): Promise<EvalRunSummary[]>;
  getRunDetail(workspaceId: string, runId: string): Promise<EvalRunDetail | null>;
  dashboard(workspaceId: string, recentLimit: number): Promise<EvalDashboard>;
  /** Boot reaper (AC-30): every `running` run → `failed`. Returns how many. */
  reapRunning(): Promise<number>;
}
