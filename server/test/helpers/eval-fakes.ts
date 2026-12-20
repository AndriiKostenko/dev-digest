import type {
  EvalCase,
  EvalCaseInput,
  EvalCaseResult,
  EvalCaseSource,
  EvalDashboard,
  EvalRunDetail,
  EvalRunSummary,
  Finding,
  Review,
  StructuredRequest,
  StructuredResult,
  UnifiedDiff,
} from '@devdigest/shared';
import { MockLLMProvider } from '../../src/adapters/mocks.js';
import { parseUnifiedDiff } from '../../src/adapters/git/diff-parser.js';
import { NotFoundError } from '../../src/platform/errors.js';
import type { EvalAgentConfig, EvalCaseSnapshot, EvalSkillInput } from '../../src/modules/eval/domain.js';
import type {
  EvalAgentRun,
  EvalAgentSource,
  EvalCaseResultWrite,
  EvalFindingSource,
  EvalLogger,
  EvalRepository,
  EvalRunFinish,
  EvalRunPreparation,
  EvalRunSnapshot,
  EvalRunStart,
} from '../../src/modules/eval/ports.js';
import { EvalService } from '../../src/modules/eval/service.js';

/**
 * Hermetic fakes for the eval service (SPEC-05): an in-memory `EvalRepository`
 * that copies cases on `startRunWithSnapshot` like the Drizzle one, an agent
 * source, and a scripted, gateable `LLMProvider`.
 */

interface StoredRun {
  workspaceId: string;
  summary: EvalRunSummary;
  config: EvalRunDetail['config'];
  results: { position: number; caseId: string | null; snapshot: EvalCaseSnapshot; result: EvalCaseResultWrite | null }[];
}

const clone = <T>(v: T): T => structuredClone(v);

export class InMemoryEvalRepository implements EvalRepository {
  cases: (EvalCase & { workspaceId: string })[] = [];
  versions = new Map<string, number>();
  runs = new Map<string, StoredRun>();
  draftSources = new Map<string, EvalFindingSource & { workspaceId: string }>();
  /** Ordered write log: `result:<runId>:<pos>`, `progress:<runId>`, `metrics:<runId>`, `status:<runId>:<status>`. */
  writes: string[] = [];
  private seq = 0;
  private clock = Date.parse('2026-12-01T00:00:00Z');

  private id(prefix: string): string {
    this.seq += 1;
    return `00000000-0000-4000-8000-${prefix}${String(this.seq).padStart(12 - prefix.length, '0')}`;
  }

  private tick(): string {
    this.clock += 1000;
    return new Date(this.clock).toISOString();
  }

  private bump(agentId: string) {
    this.versions.set(agentId, (this.versions.get(agentId) ?? 0) + 1);
  }

  private strip(c: EvalCase & { workspaceId: string }): EvalCase {
    const { workspaceId: _ws, ...rest } = c;
    return clone(rest);
  }

  async listCases(workspaceId: string, agentId: string): Promise<EvalCase[]> {
    return this.cases.filter((c) => c.workspaceId === workspaceId && c.agent_id === agentId).map((c) => this.strip(c));
  }

  async countCases(workspaceId: string, agentId: string): Promise<number> {
    return (await this.listCases(workspaceId, agentId)).length;
  }

  async getCase(workspaceId: string, caseId: string): Promise<EvalCase | null> {
    const c = this.cases.find((x) => x.workspaceId === workspaceId && x.id === caseId);
    return c ? this.strip(c) : null;
  }

  async createCase(workspaceId: string, agentId: string, input: EvalCaseInput, source: EvalCaseSource): Promise<EvalCase> {
    const at = this.tick();
    const c = {
      ...clone(input),
      id: this.id('c'),
      agent_id: agentId,
      source,
      created_at: at,
      updated_at: at,
      workspaceId,
    };
    this.cases.push(c);
    this.bump(agentId);
    return this.strip(c);
  }

  async updateCase(workspaceId: string, caseId: string, input: EvalCaseInput): Promise<EvalCase | null> {
    const i = this.cases.findIndex((x) => x.workspaceId === workspaceId && x.id === caseId);
    if (i < 0) return null;
    const prev = this.cases[i]!;
    const next = {
      ...prev,
      ...clone(input),
      source_finding_id: prev.source_finding_id,
      updated_at: this.tick(),
    };
    this.cases[i] = next;
    this.bump(prev.agent_id);
    return this.strip(next);
  }

  async deleteCase(workspaceId: string, caseId: string): Promise<boolean> {
    const i = this.cases.findIndex((x) => x.workspaceId === workspaceId && x.id === caseId);
    if (i < 0) return false;
    const [gone] = this.cases.splice(i, 1);
    this.bump(gone!.agent_id);
    for (const run of this.runs.values()) {
      for (const r of run.results) if (r.caseId === caseId) r.caseId = null;
    }
    return true;
  }

  async findDraftSource(workspaceId: string, findingId: string): Promise<EvalFindingSource | null> {
    const s = this.draftSources.get(findingId);
    if (!s || s.workspaceId !== workspaceId) return null;
    const { workspaceId: _ws, ...rest } = s;
    const existing = this.cases.find((c) => c.source_finding_id === findingId);
    return clone({ ...rest, existingCaseId: existing?.id ?? rest.existingCaseId });
  }

  async startRunWithSnapshot(
    workspaceId: string,
    agentId: string,
    prepare: (cases: EvalCase[], datasetVersion: number) => EvalRunPreparation,
  ): Promise<EvalRunStart> {
    for (const [id, run] of this.runs) {
      if (run.workspaceId === workspaceId && run.summary.agent_id === agentId && run.summary.status === 'running') {
        return { kind: 'active', id };
      }
    }
    const cases = await this.listCases(workspaceId, agentId);
    if (cases.length === 0) return { kind: 'empty' };
    const version = this.versions.get(agentId) ?? 0;
    const { config, datasetHash } = prepare(clone(cases), version);
    const id = this.id('r');
    const summary: EvalRunSummary = {
      id,
      agent_id: agentId,
      agent_name: config.agent_name,
      status: 'running',
      started_at: this.tick(),
      finished_at: null,
      agent_version: config.agent_version,
      model: config.model,
      provider: config.provider,
      prompt_sha256: config.prompt_sha256,
      dataset_version: version,
      dataset_hash: datasetHash,
      progress: { done: 0, total: cases.length },
      metrics: null,
      cost_usd: null,
      cost_complete: true,
      duration_ms: null,
      error: null,
    };
    this.runs.set(id, {
      workspaceId,
      summary,
      config: clone(config),
      results: cases.map((c, position) => ({
        position,
        caseId: c.id,
        snapshot: clone({
          name: c.name,
          input_diff: c.input_diff,
          input_meta: c.input_meta ?? null,
          expectations: c.expectations,
        }),
        result: null,
      })),
    });
    return { kind: 'started', run: clone(summary) };
  }

  async loadSnapshot(runId: string): Promise<EvalRunSnapshot | null> {
    const run = this.runs.get(runId);
    if (!run) return null;
    return clone({
      runId,
      workspaceId: run.workspaceId,
      agentId: run.summary.agent_id,
      startedAt: run.summary.started_at,
      config: run.config,
      cases: run.results.map((r) => ({ position: r.position, caseId: r.caseId, snapshot: r.snapshot })),
    });
  }

  async saveCaseResult(runId: string, position: number, result: EvalCaseResultWrite): Promise<void> {
    const run = this.runs.get(runId);
    if (!run) throw new NotFoundError('run gone');
    const row = run.results.find((r) => r.position === position);
    if (!row || row.result) return;
    row.result = clone(result);
    this.writes.push(`result:${runId}:${position}`);
    run.summary.progress.done += 1;
    this.writes.push(`progress:${runId}`);
  }

  async finishRun(runId: string, finish: EvalRunFinish): Promise<void> {
    const run = this.runs.get(runId);
    if (!run) throw new NotFoundError('run gone');
    // Mirrors the repository: a run that is no longer running keeps its metrics.
    if (run.summary.status !== 'running') return;
    run.summary.metrics = clone(finish.metrics);
    run.summary.cost_usd = finish.cost_usd;
    run.summary.cost_complete = finish.cost_complete;
    run.summary.duration_ms = finish.duration_ms;
    this.writes.push(`metrics:${runId}`);
    run.summary.status = finish.status;
    run.summary.finished_at = this.tick();
    this.writes.push(`status:${runId}:${finish.status}`);
  }

  async failRun(runId: string, error: string): Promise<void> {
    const run = this.runs.get(runId);
    if (!run || run.summary.status !== 'running') return;
    run.summary.status = 'failed';
    run.summary.error = error;
    run.summary.finished_at = this.tick();
    this.writes.push(`status:${runId}:failed`);
  }

  async listRuns(workspaceId: string, agentId: string, limit: number): Promise<EvalRunSummary[]> {
    return [...this.runs.values()]
      .filter((r) => r.workspaceId === workspaceId && r.summary.agent_id === agentId)
      .map((r) => clone(r.summary))
      .reverse()
      .slice(0, limit);
  }

  async getRunDetail(workspaceId: string, runId: string): Promise<EvalRunDetail | null> {
    const run = this.runs.get(runId);
    if (!run || run.workspaceId !== workspaceId) return null;
    const results: EvalCaseResult[] = run.results
      .filter((r) => r.result !== null)
      .map((r) => {
        const w = r.result!;
        return {
          case_id: r.caseId,
          case_name: r.snapshot.name,
          status: w.status,
          pass: w.pass,
          expectations: w.expectations,
          findings: w.findings,
          dropped: w.dropped,
          recall: w.recall,
          precision: w.precision,
          invalid_citations: w.invalid_citations,
          cost_usd: w.cost_usd,
          duration_ms: w.duration_ms,
          error: w.error,
        };
      });
    return clone({ ...run.summary, config: run.config, results });
  }

  async dashboard(workspaceId: string, recentLimit: number): Promise<EvalDashboard> {
    const runs = [...this.runs.values()].filter((r) => r.workspaceId === workspaceId).map((r) => r.summary).reverse();
    const agentIds = [...new Set(this.cases.filter((c) => c.workspaceId === workspaceId).map((c) => c.agent_id))];
    return clone({
      agents: agentIds.map((id) => ({
        agent_id: id,
        name: runs.find((r) => r.agent_id === id)?.agent_name ?? id,
        model: runs.find((r) => r.agent_id === id)?.model ?? '',
        enabled: true,
        cases_total: this.cases.filter((c) => c.agent_id === id).length,
        last_run: runs.find((r) => r.agent_id === id) ?? null,
      })),
      recent_runs: runs.slice(0, recentLimit),
    });
  }

  async reapRunning(): Promise<number> {
    let n = 0;
    for (const run of this.runs.values()) {
      if (run.summary.status !== 'running') continue;
      run.summary.status = 'failed';
      run.summary.error = 'interrupted by server restart';
      n += 1;
    }
    return n;
  }
}

// ---------------------------------------------------------------- agents

export const WS = '11111111-1111-4111-8111-111111111111';
export const OTHER_WS = '22222222-2222-4222-8222-222222222222';
export const AGENT_ID = '33333333-3333-4333-8333-333333333333';

export function agentConfig(over: Partial<EvalAgentConfig> = {}): EvalAgentConfig {
  return {
    id: AGENT_ID,
    name: 'Security Reviewer',
    version: 3,
    provider: 'openrouter',
    model: 'deepseek/deepseek-v4-flash',
    system_prompt: 'You are a security reviewer.',
    strategy: 'single-pass',
    ...over,
  };
}

/** A mutable agent source: change `config`/`skills` between runs to simulate edits. */
export class FakeAgentSource implements EvalAgentSource {
  constructor(
    public config: EvalAgentConfig = agentConfig(),
    public skills: EvalSkillInput[] = [],
    public workspaceId: string = WS,
  ) {}

  async exists(workspaceId: string, agentId: string): Promise<boolean> {
    return workspaceId === this.workspaceId && agentId === this.config.id;
  }

  async load(workspaceId: string, agentId: string): Promise<EvalAgentRun | null> {
    if (!(await this.exists(workspaceId, agentId))) return null;
    return {
      config: clone(this.config),
      skills: clone(this.skills),
      skillBlocks: this.skills.map((s) => `### ${s.name}\n${s.body}`),
    };
  }
}

// ---------------------------------------------------------------- LLM

export function finding(file: string, start: number, end = start, title = `issue at ${file}:${start}`): Finding {
  return {
    id: `f-${file}-${start}-${end}`,
    severity: 'CRITICAL',
    category: 'security',
    title,
    file,
    start_line: start,
    end_line: end,
    rationale: 'because',
    suggestion: null,
    confidence: 0.9,
  };
}

export function review(findings: Finding[]): Review {
  return { verdict: findings.length ? 'request_changes' : 'approve', summary: 's', score: 90, findings };
}

/** The system and user message text of a structured request. */
export function promptOf(req: StructuredRequest<unknown>): { system: string; user: string } {
  const system = req.messages.find((m) => m.role === 'system')?.content ?? '';
  const user = req.messages.find((m) => m.role === 'user')?.content ?? '';
  return { system: String(system), user: String(user) };
}

export type Responder = (req: StructuredRequest<unknown>) => Review | Promise<Review>;

/**
 * An LLM whose structured answer comes from `respond` (keyed on the prompt).
 * `hold(match)` parks every call whose user message contains `match` until
 * `release()`; a parked call rejects when its abort signal fires.
 */
export class ScriptedLLMProvider extends MockLLMProvider {
  private holds: { match: string; gate: Promise<void>; open: () => void }[] = [];
  /** Resolves once a held call is parked (so a test can edit cases while it waits). */
  parked: Promise<void>;
  private markParked!: () => void;
  costUsd: number | null = 0.002;

  constructor(private respond: Responder) {
    super('openai');
    this.parked = new Promise((r) => (this.markParked = r));
  }

  hold(match: string): void {
    let open!: () => void;
    const gate = new Promise<void>((r) => (open = r));
    this.holds.push({ match, gate, open });
  }

  release(): void {
    for (const h of this.holds) h.open();
    this.holds = [];
  }

  override async completeStructured<T>(req: StructuredRequest<T>): Promise<StructuredResult<T>> {
    this.calls.push({ method: 'completeStructured', req });
    const { user } = promptOf(req as StructuredRequest<unknown>);
    const held = this.holds.find((h) => user.includes(h.match));
    if (held) {
      this.markParked();
      await new Promise<void>((resolve, reject) => {
        held.gate.then(resolve);
        req.signal?.addEventListener('abort', () => reject(req.signal?.reason ?? new Error('aborted')));
      });
    }
    const data = (await this.respond(req as StructuredRequest<unknown>)) as unknown as T;
    return { data, model: req.model, tokensIn: 10, tokensOut: 5, costUsd: this.costUsd, raw: '{}', attempts: 1 };
  }
}

// ---------------------------------------------------------------- service

export const silentLog: EvalLogger = { info: () => {}, warn: () => {} };

export function makeEvalService(opts: {
  repo?: InMemoryEvalRepository;
  agents?: FakeAgentSource;
  llm: MockLLMProvider | ((provider: string) => Promise<MockLLMProvider>);
  parseDiff?: (text: string) => UnifiedDiff;
  log?: EvalLogger;
}) {
  const repo = opts.repo ?? new InMemoryEvalRepository();
  const agents = opts.agents ?? new FakeAgentSource();
  const llm = opts.llm;
  const service = new EvalService({
    repo,
    agents,
    llm: typeof llm === 'function' ? llm : async () => llm,
    parseDiff: opts.parseDiff ?? parseUnifiedDiff,
    log: opts.log ?? silentLog,
  });
  return { service, repo, agents };
}

/** A one-file diff whose new side holds `lines` starting at line 1. */
export function oneFileDiff(path: string, lines: string[]): string {
  return [
    `diff --git a/${path} b/${path}`,
    `--- a/${path}`,
    `+++ b/${path}`,
    `@@ -0,0 +1,${lines.length} @@`,
    ...lines.map((l) => `+${l}`),
  ].join('\n');
}
