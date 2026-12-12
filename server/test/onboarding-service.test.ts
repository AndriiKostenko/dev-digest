import { describe, it, expect } from 'vitest';
import type {
  CompletionResult,
  LLMProvider,
  ModelInfo,
  OnboardingTour,
  StructuredRequest,
  StructuredResult,
} from '@devdigest/shared';
import { MockCloneRoot, MockLLMProvider } from '../src/adapters/mocks.js';
import { AppError, ExternalServiceError, httpStatusOf } from '../src/platform/errors.js';
import { OnboardingService } from '../src/modules/onboarding/service.js';
import type { IndexCoverageView, RankedFileView } from '../src/modules/onboarding/domain.js';
import type {
  Logger,
  OnboardingIndexReader,
  OnboardingRepo,
  OnboardingRepository,
} from '../src/modules/onboarding/ports.js';

/**
 * SPEC-03 onboarding use cases with hand-written port fakes (no DB, no network).
 * Covers the single LLM call and its budgets, single flight, failure mapping,
 * the `onboarding generated` log line and the no-clone refusal.
 */

const WS = 'ws-1';
const REPO_ID = 'repo-1';
const CLONE = '/clones/acme/demo';
const SYSTEM_PROMPT = 'SYSTEM-PROMPT-SENTINEL: write the onboarding tour';
const PKG_SENTINEL = 'PKG-CONTENT-SENTINEL';

const COVERAGE: IndexCoverageView = {
  enabled: true,
  status: 'full',
  lastIndexedSha: 'abc123',
  filesIndexed: 3,
  totalCandidates: 3,
  bounded: 0,
  skippedTooLarge: 0,
};

const RANKED: RankedFileView[] = [
  { path: 'src/app.ts', rank: 0.9, importers: 4, excluded: false },
  { path: 'src/db.ts', rank: 0.6, importers: 2, excluded: false },
  { path: 'src/util.ts', rank: 0.3, importers: 1, excluded: false },
];

const DRAFT = {
  architecture: { prose: 'A small service.', diagram: null },
  critical_paths: [{ path: 'src/app.ts', reason: 'Entry point.' }],
  run_steps: [],
  reading_path: [{ path: 'src/app.ts', reason: 'Start here.' }],
  first_tasks: [{ title: 'Add a test', description: 'Cover db.', paths: ['src/db.ts'] }],
};

// ---------------------------------------------------------------- fakes

class FakeRepo implements OnboardingRepository {
  saved: OnboardingTour[] = [];
  constructor(
    public repo: OnboardingRepo | null = { id: REPO_ID, fullName: 'acme/demo', clonePath: CLONE },
    public stored: OnboardingTour | null = null,
    public cloneJob = false,
  ) {}
  async findRepo(workspaceId: string, repoId: string) {
    return workspaceId === WS && this.repo?.id === repoId ? this.repo : null;
  }
  async cloneJobActive() {
    return this.cloneJob;
  }
  async getTour() {
    return this.stored;
  }
  async saveTour(_repoId: string, tour: OnboardingTour) {
    this.saved.push(tour);
    this.stored = tour;
    return true;
  }
}

class FakeIndex implements OnboardingIndexReader {
  coverageCalls: Array<{ recount?: boolean } | undefined> = [];
  constructor(private coverage: IndexCoverageView = COVERAGE) {}
  async getIndexCoverage(_repoId: string, opts?: { recount?: boolean }) {
    this.coverageCalls.push(opts);
    return this.coverage;
  }
  async getRankedFiles() {
    return RANKED;
  }
}

class RecordingLog implements Logger {
  infos: Array<{ obj: Record<string, unknown>; msg: string }> = [];
  warns: Array<{ obj: Record<string, unknown>; msg: string }> = [];
  info(obj: object, msg: string) {
    this.infos.push({ obj: obj as Record<string, unknown>, msg });
  }
  warn(obj: object, msg: string) {
    this.warns.push({ obj: obj as Record<string, unknown>, msg });
  }
  generated() {
    return this.infos.filter((l) => l.msg === 'onboarding generated');
  }
}

/** An LLM whose structured call waits for `release()` / `fail()` (server/INSIGHTS.md gated pattern). */
class GatedLLM implements LLMProvider {
  readonly id = 'openrouter' as const;
  calls: StructuredRequest<unknown>[] = [];
  private gate!: { resolve: () => void; reject: (e: Error) => void };
  private gated = new Promise<void>((resolve, reject) => (this.gate = { resolve, reject }));
  private startedResolve!: () => void;
  readonly started = new Promise<void>((r) => (this.startedResolve = r));
  constructor(private costUsd: number | null = 0.0042) {}
  release() {
    this.gate.resolve();
  }
  fail(err: Error) {
    this.gate.reject(err);
  }
  reset() {
    this.gated = new Promise<void>((resolve, reject) => (this.gate = { resolve, reject }));
  }
  async listModels(): Promise<ModelInfo[]> {
    return [];
  }
  async complete(): Promise<CompletionResult> {
    throw new Error('not used');
  }
  async embed(): Promise<number[][]> {
    return [];
  }
  async completeStructured<T>(req: StructuredRequest<T>): Promise<StructuredResult<T>> {
    this.calls.push(req as StructuredRequest<unknown>);
    this.startedResolve();
    await this.gated;
    const data = req.schema.parse(DRAFT);
    return { data, model: req.model, tokensIn: 1234, tokensOut: 567, costUsd: this.costUsd, raw: '{}', attempts: 1 };
  }
}

function makeService(opts: {
  repo?: FakeRepo;
  index?: FakeIndex;
  llm?: LLMProvider;
  cloneRoot?: MockCloneRoot;
} = {}) {
  const repo = opts.repo ?? new FakeRepo();
  const index = opts.index ?? new FakeIndex();
  const llm = opts.llm ?? new MockLLMProvider('openai', { structuredBySchema: { OnboardingDraft: DRAFT } });
  const cloneRoot =
    opts.cloneRoot ??
    new MockCloneRoot({
      [CLONE]: {
        files: { 'package.json': JSON.stringify({ name: PKG_SENTINEL, scripts: { dev: 'tsx src/app.ts' } }) },
        dirs: ['src'],
      },
    });
  const log = new RecordingLog();
  const providers: string[] = [];
  const service = new OnboardingService({
    repo,
    index,
    cloneRoot,
    tokenizer: { count: (t: string) => Math.ceil(t.length / 4) },
    llm: async (provider) => {
      providers.push(provider);
      return llm;
    },
    resolveModel: async () => ({ provider: 'openrouter', model: 'deepseek/deepseek-v4-flash' }),
    systemPrompt: async () => SYSTEM_PROMPT,
    log,
  });
  return { service, repo, index, llm, log, providers, cloneRoot };
}

function structuredCalls(llm: LLMProvider): StructuredRequest<unknown>[] {
  if (llm instanceof GatedLLM) return llm.calls;
  return (llm as MockLLMProvider).calls
    .filter((c) => c.method === 'completeStructured')
    .map((c) => c.req as StructuredRequest<unknown>);
}

// ---------------------------------------------------------------- tests

describe('OnboardingService.generate — one LLM call (AC-17, AC-18)', () => {
  it('AC-17: exactly one structured call, no retries, on the onboarding feature model', async () => {
    const { service, llm, providers } = makeService();
    const state = await service.generate(WS, REPO_ID);
    const calls = structuredCalls(llm);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.maxRetries).toBe(0);
    expect(calls[0]!.model).toBe('deepseek/deepseek-v4-flash');
    expect(providers).toEqual(['openrouter']);
    expect(state.tour.status).toBe('complete');
  });

  it('AC-18 / NFR-3: output cap 4,000 tokens and a 180 s timeout', async () => {
    const { service, llm } = makeService();
    await service.generate(WS, REPO_ID);
    const [req] = structuredCalls(llm);
    expect(req!.maxTokens).toBe(4000);
    expect(req!.timeoutMs).toBe(180_000);
  });

  it('R4: only generation asks the index to recount; GET never does', async () => {
    const { service, index } = makeService();
    await service.get(WS, REPO_ID);
    expect(index.coverageCalls.every((o) => o?.recount !== true)).toBe(true);
    await service.generate(WS, REPO_ID);
    expect(index.coverageCalls.some((o) => o?.recount === true)).toBe(true);
  });

  it('AC-13: GET makes zero LLM calls', async () => {
    const { service, llm, providers } = makeService();
    const state = await service.get(WS, REPO_ID);
    expect(structuredCalls(llm)).toHaveLength(0);
    expect(providers).toEqual([]);
    expect(state.stored).toBe(false);
    expect(state.tour.status).toBe('skeleton');
  });
});

describe('single flight (AC-21, R6)', () => {
  it('AC-21: a second request while one runs gets the same result with no second LLM call', async () => {
    const llm = new GatedLLM();
    const { service, repo, log } = makeService({ llm });
    const first = service.generate(WS, REPO_ID);
    await llm.started;
    const second = service.generate(WS, REPO_ID);
    llm.release();
    const [a, b] = await Promise.all([first, second]);
    expect(llm.calls).toHaveLength(1);
    expect(b).toEqual(a);
    expect(repo.saved).toHaveLength(1);
    // R5: joined callers write no log line of their own.
    expect(log.generated()).toHaveLength(1);
  });

  it('R6: on failure both callers get the same error; a third call starts a fresh generation', async () => {
    const llm = new GatedLLM();
    const { service, log } = makeService({ llm });
    // Fired in the same tick (double click).
    const first = service.generate(WS, REPO_ID);
    const second = service.generate(WS, REPO_ID);
    const settled = Promise.allSettled([first, second]);
    await llm.started;
    llm.fail(new Error('upstream 500'));
    const [ra, rb] = await settled;
    expect(ra.status).toBe('rejected');
    expect(rb.status).toBe('rejected');
    const ea = (ra as PromiseRejectedResult).reason;
    const eb = (rb as PromiseRejectedResult).reason;
    expect(eb).toBe(ea);
    expect(llm.calls).toHaveLength(1);
    expect(log.generated()).toHaveLength(1);

    // The in-flight entry was cleared: the next call makes its own LLM call.
    llm.reset();
    const third = service.generate(WS, REPO_ID);
    llm.release();
    await expect(third).resolves.toMatchObject({ tour: { status: 'complete' } });
    expect(llm.calls).toHaveLength(2);
    expect(log.generated()).toHaveLength(2);
  });
});

describe('model failure (AC-23, AC-24)', () => {
  const failing = () =>
    // A fixture that fails the draft schema: same path as invalid model JSON (AC-23).
    new MockLLMProvider('openai', { structuredBySchema: { OnboardingDraft: { architecture: 'nope' } } });

  it('AC-23: error names provider and model, points to Settings → Feature Models, stored tour unchanged', async () => {
    const prior = (await makeService().service.generate(WS, REPO_ID)).tour;
    const repo = new FakeRepo(undefined, prior);
    const { service } = makeService({ repo, llm: failing() });
    const err = await service.generate(WS, REPO_ID).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ExternalServiceError);
    const e = err as ExternalServiceError;
    expect(httpStatusOf(e)).toBe(502);
    expect(e.message).toContain('openrouter');
    expect(e.message).toContain('deepseek/deepseek-v4-flash');
    expect(e.message).toContain('Settings → Feature Models');
    expect(repo.saved).toHaveLength(0);
    expect(repo.stored).toBe(prior);
  });

  it('AC-24 / R2: with no stored tour the error carries the deterministic skeleton marked `unavailable`', async () => {
    const { service, repo } = makeService({ llm: failing() });
    const err = (await service.generate(WS, REPO_ID).catch((e: unknown) => e)) as ExternalServiceError;
    const details = err.details as { provider: string; model: string; tour: OnboardingTour };
    expect(details.provider).toBe('openrouter');
    expect(details.model).toBe('deepseek/deepseek-v4-flash');
    expect(details.tour.status).toBe('unavailable');
    expect(details.tour.sections.critical_paths.map((p) => p.path)).toEqual(['src/app.ts', 'src/db.ts', 'src/util.ts']);
    expect(details.tour.sections.first_tasks).toEqual([]);
    expect(details.tour.sections.architecture.prose).toBeNull();
    expect(repo.saved).toHaveLength(0);
  });
});

describe('the `onboarding generated` log line (AC-25…AC-28, R5)', () => {
  it('AC-25 / AC-26: one info line with every field; llmCalls equals the calls made', async () => {
    const llm = new GatedLLM(0.0042);
    const { service, log } = makeService({ llm });
    const p = service.generate(WS, REPO_ID);
    llm.release();
    await p;
    const lines = log.generated();
    expect(lines).toHaveLength(1);
    expect(lines[0]!.obj).toEqual({
      repoId: REPO_ID,
      provider: 'openrouter',
      model: 'deepseek/deepseek-v4-flash',
      llmCalls: 1,
      tokensIn: 1234,
      tokensOut: 567,
      costUsd: 0.0042,
      durationMs: expect.any(Number),
      tourStatus: 'complete',
      droppedItems: 0,
    });
    expect(lines[0]!.obj.llmCalls).toBe(llm.calls.length);
  });

  it('AC-25: a failed generation still writes exactly one line, with llmCalls 1', async () => {
    const llm = new GatedLLM();
    const { service, log } = makeService({ llm });
    const p = service.generate(WS, REPO_ID).catch(() => undefined);
    await llm.started;
    llm.fail(new Error('timeout'));
    await p;
    const lines = log.generated();
    expect(lines).toHaveLength(1);
    expect(lines[0]!.obj).toMatchObject({ llmCalls: 1, tourStatus: 'unavailable', provider: 'openrouter' });
  });

  it('AC-27: no reported cost → costUsd null, never 0', async () => {
    const llm = new GatedLLM(null);
    const { service, log } = makeService({ llm });
    const p = service.generate(WS, REPO_ID);
    llm.release();
    await p;
    expect(log.generated()[0]!.obj.costUsd).toBeNull();
  });

  it('AC-28: the line carries no prompt text or file content', async () => {
    const { service, log } = makeService();
    await service.generate(WS, REPO_ID);
    const text = JSON.stringify(log.generated());
    expect(text).not.toContain('SYSTEM-PROMPT-SENTINEL');
    expect(text).not.toContain(PKG_SENTINEL);
  });
});

describe('no clone (AC-43) and workspace scope (AC-14)', () => {
  it('AC-43: no clone path → 409 clone_missing and no LLM call', async () => {
    const repo = new FakeRepo({ id: REPO_ID, fullName: 'acme/demo', clonePath: null });
    const { service, llm, log } = makeService({ repo });
    const err = await service.generate(WS, REPO_ID).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AppError);
    expect((err as AppError).code).toBe('clone_missing');
    expect(httpStatusOf(err as AppError)).toBe(409);
    expect(structuredCalls(llm)).toHaveLength(0);
    expect(log.generated()).toHaveLength(0);
  });

  it('AC-43: a clone path whose directory is gone is also clone_missing', async () => {
    const { service, llm } = makeService({ cloneRoot: new MockCloneRoot({}) });
    await expect(service.generate(WS, REPO_ID)).rejects.toMatchObject({ code: 'clone_missing' });
    expect(structuredCalls(llm)).toHaveLength(0);
  });

  it('AC-14: another workspace gets 404 on both use cases', async () => {
    const { service, llm } = makeService();
    await expect(service.get('other-ws', REPO_ID)).rejects.toMatchObject({ code: 'not_found' });
    await expect(service.generate('other-ws', REPO_ID)).rejects.toMatchObject({ code: 'not_found' });
    expect(structuredCalls(llm)).toHaveLength(0);
  });
});
