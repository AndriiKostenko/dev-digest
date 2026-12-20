import type {
  EvalCase,
  EvalCaseDraft,
  EvalCaseInput,
  EvalDashboard,
  EvalRunComparison,
  EvalRunDetail,
  EvalRunSummary,
  Finding,
  LLMProvider,
  UnifiedDiff,
} from '@devdigest/shared';
import { aggregateRunMetrics, reviewPullRequest, scoreCase, wrapUntrusted } from '@devdigest/reviewer-core';
import { AppError, ConfigError, ExternalServiceError, NotFoundError } from '../../platform/errors.js';
import {
  EVAL_CASE_DEADLINE_MS,
  EVAL_DASHBOARD_RECENT_LIMIT,
  EVAL_HISTORY_LIMIT,
  EVAL_RUN_CONCURRENCY,
} from './constants.js';
import {
  assertCanAddCase,
  buildConfigSnapshot,
  buildDraft,
  compareRuns,
  datasetHash,
  runCost,
  runStatus,
  validateCaseInput,
} from './domain.js';
import type {
  EvalAgentSource,
  EvalCaseResultWrite,
  EvalLlmFactory,
  EvalLogger,
  EvalRepository,
  EvalRunSnapshot,
  EvalSnapshotCase,
} from './ports.js';

export interface EvalServiceDeps {
  repo: EvalRepository;
  agents: EvalAgentSource;
  llm: EvalLlmFactory;
  /** Unified diff text → hunks (injected: the parser is an adapter). */
  parseDiff: (text: string) => UnifiedDiff;
  log: EvalLogger;
}

/** The longest case error reason stored on a result. */
const CASE_ERROR_MAX = 500;

/** Task framing for one eval case: the PR title (if any) is wrapped as untrusted data. */
function evalTaskLine(title: string | undefined): string {
  const head = title
    ? `Review this pull request. Its title follows as untrusted data:\n${wrapUntrusted('pr-title', title)}\n`
    : 'Review this pull request.\n';
  return (
    head +
    'Report only the distinct, high-value findings you can defend, each citing an exact file and line range ' +
    'that appears in the diff. Zero findings is a valid result.'
  );
}

class CaseDeadlineError extends Error {
  constructor() {
    super(`timed out after ${EVAL_CASE_DEADLINE_MS / 1000} s`);
  }
}

/** Fixed case error reasons: raw infrastructure messages never reach the client (AC-28). */
const CASE_ERROR_UNPARSABLE = 'model output could not be parsed';
const CASE_ERROR_MODEL = 'model call failed';
const CASE_ERROR_GENERIC = 'review failed';
const CASE_ERROR_INVALID_EXPECTATIONS = 'stored expectations are invalid';

/** An errored case result: not scored, no findings. */
function caseErrorResult(error: string, durationMs: number): EvalCaseResultWrite {
  return {
    status: 'error',
    pass: null,
    expectations: [],
    findings: [],
    dropped: [],
    recall: null,
    precision: null,
    invalid_citations: 0,
    cost_usd: null,
    duration_ms: durationMs,
    error,
  };
}

/**
 * The reason stored on an errored case result. Only messages the server writes
 * itself pass through (the deadline, a `ConfigError`); everything else maps to a
 * fixed reason, and the caller logs the raw message server-side.
 */
function caseErrorReason(err: unknown): string {
  if (err instanceof CaseDeadlineError) return err.message;
  if (err instanceof ConfigError) return err.message.slice(0, CASE_ERROR_MAX);
  const msg = err instanceof Error ? err.message : '';
  // Adapters and the OpenRouter provider throw "... structured output failed schema validation ...".
  if (/failed schema validation/i.test(msg) || err instanceof SyntaxError) return CASE_ERROR_UNPARSABLE;
  if (err instanceof ExternalServiceError) return CASE_ERROR_MODEL;
  return CASE_ERROR_GENERIC;
}

/**
 * Application ring of the eval pipeline (SPEC-05): case CRUD and drafts, run
 * start over a frozen snapshot, background execution through the shared review
 * engine, code-only scoring, history, compare and the dashboard.
 */
export class EvalService {
  /** Background executions by run id (tests await them through `settled`). */
  private readonly inFlight = new Map<string, Promise<void>>();

  constructor(private readonly deps: EvalServiceDeps) {}

  // -------------------------------------------------------------- cases

  /** POST /findings/:id/eval-case-draft — nothing is persisted (AC-3…AC-9). */
  async draftFromFinding(workspaceId: string, findingId: string): Promise<EvalCaseDraft> {
    const src = await this.deps.repo.findDraftSource(workspaceId, findingId);
    if (!src) throw new NotFoundError('Finding not found');
    if (!src.agent) {
      throw new AppError('eval_draft_unavailable', 'This finding comes from a review without an agent');
    }
    if (src.filePatch === null) {
      throw new AppError('eval_draft_unavailable', `The diff of ${src.finding.file} is not available`);
    }
    return buildDraft({ ...src, agent: src.agent, filePatch: src.filePatch }, this.deps.parseDiff);
  }

  async listCases(workspaceId: string, agentId: string): Promise<EvalCase[]> {
    await this.requireAgent(workspaceId, agentId);
    return this.deps.repo.listCases(workspaceId, agentId);
  }

  async getCase(workspaceId: string, caseId: string): Promise<EvalCase> {
    const found = await this.deps.repo.getCase(workspaceId, caseId);
    if (!found) throw new NotFoundError('Eval case not found');
    return found;
  }

  async createCase(workspaceId: string, agentId: string, input: EvalCaseInput): Promise<EvalCase> {
    await this.requireAgent(workspaceId, agentId);
    validateCaseInput(input, this.deps.parseDiff(input.input_diff));
    assertCanAddCase(await this.deps.repo.countCases(workspaceId, agentId));
    const source = input.source_finding_id ? 'finding' : 'manual';
    return this.deps.repo.createCase(workspaceId, agentId, input, source);
  }

  async updateCase(workspaceId: string, caseId: string, input: EvalCaseInput): Promise<EvalCase> {
    validateCaseInput(input, this.deps.parseDiff(input.input_diff));
    const updated = await this.deps.repo.updateCase(workspaceId, caseId, input);
    if (!updated) throw new NotFoundError('Eval case not found');
    return updated;
  }

  async deleteCase(workspaceId: string, caseId: string): Promise<void> {
    if (!(await this.deps.repo.deleteCase(workspaceId, caseId))) {
      throw new NotFoundError('Eval case not found');
    }
  }

  // -------------------------------------------------------------- runs

  /**
   * POST /agents/:id/eval-runs (AC-17…AC-21, AC-24). Freezes the cases and the
   * config in one transaction, returns the `running` run at once and executes it
   * in the background (not awaited, like review runs).
   */
  async startRun(workspaceId: string, agentId: string): Promise<EvalRunSummary> {
    const agent = await this.deps.agents.load(workspaceId, agentId);
    if (!agent) throw new NotFoundError('Agent not found');
    const config = buildConfigSnapshot(agent.config, agent.skills);

    const start = await this.deps.repo.startRunWithSnapshot(workspaceId, agentId, (cases) => ({
      config,
      datasetHash: datasetHash(cases),
    }));
    if (start.kind === 'empty') throw new AppError('eval_no_cases', 'This agent has no eval cases');
    if (start.kind === 'active') {
      throw new AppError('eval_run_active', `An eval run is already running: ${start.id}`);
    }

    const runId = start.run.id;
    // Skill blocks are captured with the config at start, so mid-run skill edits do not leak in.
    const execution = this.execute(runId, agent.skillBlocks)
      .catch((err) => {
        this.deps.log.warn({ runId, err: (err as Error).message }, 'eval: background execution crashed');
      })
      .finally(() => this.inFlight.delete(runId));
    this.inFlight.set(runId, execution);
    return start.run;
  }

  /** Resolves when the run's background execution has ended (or at once when none is in flight). */
  async settled(runId: string): Promise<void> {
    await this.inFlight.get(runId);
  }

  async listRuns(workspaceId: string, agentId: string, limit?: number): Promise<EvalRunSummary[]> {
    await this.requireAgent(workspaceId, agentId);
    const n = Math.min(limit ?? EVAL_HISTORY_LIMIT, EVAL_HISTORY_LIMIT);
    return this.deps.repo.listRuns(workspaceId, agentId, n);
  }

  async getRun(workspaceId: string, runId: string): Promise<EvalRunDetail> {
    const run = await this.deps.repo.getRunDetail(workspaceId, runId);
    if (!run) throw new NotFoundError('Eval run not found');
    return run;
  }

  /** GET /eval-runs/compare (AC-49…AC-54): 404 for an unknown run, 422 for different agents or unfinished runs. */
  async compare(workspaceId: string, baseId: string, headId: string): Promise<EvalRunComparison> {
    const [base, head] = await Promise.all([this.getRun(workspaceId, baseId), this.getRun(workspaceId, headId)]);
    return compareRuns(base, head);
  }

  dashboard(workspaceId: string): Promise<EvalDashboard> {
    return this.deps.repo.dashboard(workspaceId, EVAL_DASHBOARD_RECENT_LIMIT);
  }

  /** Boot reaper (AC-30). */
  reapInterrupted(): Promise<number> {
    return this.deps.repo.reapRunning();
  }

  // -------------------------------------------------------------- internals

  private async requireAgent(workspaceId: string, agentId: string): Promise<void> {
    if (!(await this.deps.agents.exists(workspaceId, agentId))) throw new NotFoundError('Agent not found');
  }

  /**
   * Run every snapshot case (at most `EVAL_RUN_CONCURRENCY` at a time), score it
   * and store its result, then store the metrics and only then the terminal
   * status (AC-25, AC-26). The snapshot is the only case input (AC-19). Any
   * persistence failure (e.g. the agent was deleted) is logged, never thrown.
   */
  private async execute(runId: string, skillBlocks: string[]): Promise<void> {
    const started = Date.now();
    try {
      const snapshot = await this.deps.repo.loadSnapshot(runId);
      if (!snapshot) return;

      let llm: LLMProvider;
      try {
        llm = await this.deps.llm(snapshot.config.provider);
      } catch (err) {
        const reason =
          err instanceof ConfigError ? err.message : `Could not resolve the ${snapshot.config.provider} provider`;
        await this.deps.repo.failRun(runId, reason); // AC-22: before any case runs
        return;
      }

      const results: EvalCaseResultWrite[] = new Array(snapshot.cases.length);
      let next = 0;
      const worker = async () => {
        while (next < snapshot.cases.length) {
          const index = next++;
          const c = snapshot.cases[index]!;
          const result = await this.runCase(snapshot, c, llm, skillBlocks);
          results[index] = result;
          await this.deps.repo.saveCaseResult(runId, c.position, result);
        }
      };
      const workers = Math.min(EVAL_RUN_CONCURRENCY, snapshot.cases.length);
      await Promise.all(Array.from({ length: workers }, worker));

      const cost = runCost(results);
      await this.deps.repo.finishRun(runId, {
        metrics: aggregateRunMetrics(results),
        cost_usd: cost.cost_usd,
        cost_complete: cost.cost_complete,
        duration_ms: Date.now() - started,
        status: runStatus(results),
      });
    } catch (err) {
      this.deps.log.warn({ runId, err: (err as Error).message }, 'eval: run execution failed');
      try {
        await this.deps.repo.failRun(runId, 'The run stopped on an internal error');
      } catch {
        // The run may be gone (agent deleted): nothing left to record.
      }
    }
  }

  /** One case through the shared engine (AC-23, AC-41), then pure scoring (AC-31). */
  private async runCase(
    snapshot: EvalRunSnapshot,
    c: EvalSnapshotCase,
    llm: LLMProvider,
    skillBlocks: string[],
  ): Promise<EvalCaseResultWrite> {
    const { config } = snapshot;
    const { input_diff, input_meta, expectations } = c.snapshot;
    if (c.snapshot.expectations_invalid) {
      // Scoring against no expectations would pass vacuously: record the case as an error, no engine call.
      this.deps.log.warn(
        { runId: snapshot.runId, caseId: c.caseId, position: c.position },
        'eval: stored expectations of the case are invalid',
      );
      return caseErrorResult(CASE_ERROR_INVALID_EXPECTATIONS, 0);
    }
    const started = Date.now();
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const deadline = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        const err = new CaseDeadlineError();
        controller.abort(err);
        reject(err);
      }, EVAL_CASE_DEADLINE_MS);
    });

    try {
      const review = reviewPullRequest({
        systemPrompt: config.system_prompt,
        model: config.model,
        strategy: config.strategy,
        diff: this.deps.parseDiff(input_diff),
        llm,
        ...(skillBlocks.length > 0 ? { skills: skillBlocks } : {}),
        ...(input_meta?.pr_body ? { prDescription: input_meta.pr_body } : {}),
        task: evalTaskLine(input_meta?.pr_title),
        signal: controller.signal,
      });
      // The race keeps the deadline even for a provider that ignores the signal.
      const outcome = await Promise.race([review, deadline]);
      const grounded = outcome.review.findings;
      const raw: Finding[] = [...grounded, ...outcome.dropped.map((d) => d.finding)];
      const score = scoreCase({ expectations, raw, grounded });
      return {
        status: 'scored',
        pass: score.pass,
        expectations: score.expectations,
        findings: score.findings,
        dropped: outcome.dropped.map((d) => ({
          file: d.finding.file,
          start_line: d.finding.start_line,
          end_line: d.finding.end_line,
          title: d.finding.title,
          reason: d.reason,
        })),
        recall: score.recall,
        precision: score.precision,
        invalid_citations: score.invalid_citations,
        cost_usd: outcome.costUsd,
        duration_ms: Date.now() - started,
        error: null,
      };
    } catch (err) {
      const error = caseErrorReason(err);
      this.deps.log.warn(
        { runId: snapshot.runId, caseId: c.caseId, position: c.position, err: err instanceof Error ? err.message : String(err) },
        'eval: case failed',
      );
      return caseErrorResult(error, Date.now() - started);
    } finally {
      clearTimeout(timer);
    }
  }
}
