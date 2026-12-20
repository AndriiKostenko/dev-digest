import type {
  EvalCase,
  EvalCaseInput,
  EvalCaseSource,
  EvalDashboard,
  EvalRunDetail,
  EvalRunSummary,
} from '@devdigest/shared';
import type { DbOrTx } from '../../db/client.js';
import type {
  EvalCaseResultWrite,
  EvalFindingSource,
  EvalRepository,
  EvalRunFinish,
  EvalRunPreparation,
  EvalRunSnapshot,
  EvalRunStart,
} from './ports.js';
import * as caseRepo from './repository/case.repo.js';
import * as runRepo from './repository/run.repo.js';
import * as sourceRepo from './repository/source.repo.js';

/**
 * Infrastructure ring: the only code that knows the eval tables (`eval_cases`,
 * `eval_runs`, `eval_run_results`, `eval_dataset_versions`). Queries live under
 * `./repository/` by aggregate; this class composes them behind the port and
 * returns contract or domain types only.
 */
export class DrizzleEvalRepository implements EvalRepository {
  constructor(private readonly db: DbOrTx) {}

  // ---- cases

  listCases(workspaceId: string, agentId: string): Promise<EvalCase[]> {
    return caseRepo.listCases(this.db, workspaceId, agentId);
  }

  countCases(workspaceId: string, agentId: string): Promise<number> {
    return caseRepo.countCases(this.db, workspaceId, agentId);
  }

  getCase(workspaceId: string, caseId: string): Promise<EvalCase | null> {
    return caseRepo.getCase(this.db, workspaceId, caseId);
  }

  createCase(workspaceId: string, agentId: string, input: EvalCaseInput, source: EvalCaseSource): Promise<EvalCase> {
    return caseRepo.createCase(this.db, workspaceId, agentId, input, source);
  }

  updateCase(workspaceId: string, caseId: string, input: EvalCaseInput): Promise<EvalCase | null> {
    return caseRepo.updateCase(this.db, workspaceId, caseId, input);
  }

  deleteCase(workspaceId: string, caseId: string): Promise<boolean> {
    return caseRepo.deleteCase(this.db, workspaceId, caseId);
  }

  // ---- draft source

  findDraftSource(workspaceId: string, findingId: string): Promise<EvalFindingSource | null> {
    return sourceRepo.findDraftSource(this.db, workspaceId, findingId);
  }

  // ---- runs

  startRunWithSnapshot(
    workspaceId: string,
    agentId: string,
    prepare: (cases: EvalCase[], datasetVersion: number) => EvalRunPreparation,
  ): Promise<EvalRunStart> {
    return runRepo.startRunWithSnapshot(this.db, workspaceId, agentId, prepare);
  }

  loadSnapshot(runId: string): Promise<EvalRunSnapshot | null> {
    return runRepo.loadSnapshot(this.db, runId);
  }

  saveCaseResult(runId: string, position: number, result: EvalCaseResultWrite): Promise<void> {
    return runRepo.saveCaseResult(this.db, runId, position, result);
  }

  finishRun(runId: string, finish: EvalRunFinish): Promise<void> {
    return runRepo.finishRun(this.db, runId, finish);
  }

  failRun(runId: string, error: string): Promise<void> {
    return runRepo.failRun(this.db, runId, error);
  }

  listRuns(workspaceId: string, agentId: string, limit: number): Promise<EvalRunSummary[]> {
    return runRepo.listRuns(this.db, workspaceId, agentId, limit);
  }

  getRunDetail(workspaceId: string, runId: string): Promise<EvalRunDetail | null> {
    return runRepo.getRunDetail(this.db, workspaceId, runId);
  }

  dashboard(workspaceId: string, recentLimit: number): Promise<EvalDashboard> {
    return runRepo.dashboard(this.db, workspaceId, recentLimit);
  }

  reapRunning(): Promise<number> {
    return runRepo.reapRunning(this.db);
  }
}
