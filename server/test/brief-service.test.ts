import { afterEach, describe, it, expect, vi } from 'vitest';
import type {
  BlastRadius,
  BriefGeneration,
  CompletionResult,
  LLMProvider,
  ModelInfo,
  PrBrief,
  PrIntentResponse,
  Provider,
  SmartDiff,
  StructuredRequest,
  StructuredResult,
} from '@devdigest/shared';
import { ExternalServiceError, NotFoundError, httpStatusOf } from '../src/platform/errors.js';
import { BriefService, type BriefServiceDeps } from '../src/modules/brief/service.js';
import type { BriefChangedFile } from '../src/modules/brief/domain.js';
import type { BriefPull, BriefRepository, Logger } from '../src/modules/brief/ports.js';

/**
 * SPEC-04 brief use cases with hand-written port fakes (no DB, no network):
 * model resolution, one LLM call with one repair attempt, the 60 s abort,
 * single flight, failure mapping and the `brief generated` log line.
 */

const WS = 'ws-1';
const PR_ID = 'pr-1';
const HEAD = 'head-2';
const TITLE = 'TITLE-SENTINEL add rate limiting';
const BODY = 'BODY-SENTINEL limit the public API';
const SUMMARY = 'SUMMARY-SENTINEL adds a limiter';
const REASON = 'REASON-SENTINEL check the window';

const PULL: BriefPull = { id: PR_ID, repoId: 'repo-1', title: TITLE, body: BODY, headSha: HEAD, clonePath: '/clones/x' };
const FILES: BriefChangedFile[] = [
  { path: 'src/rl.ts', additions: 3, deletions: 1, patch: '@@ -1,2 +10,3 @@ fn\n+PATCH-BODY-SENTINEL\n-x' },
];

const GEN: BriefGeneration = {
  summary: SUMMARY,
  risks: [
    { kind: 'concurrency', title: 'Window race', explanation: 'x', severity: 'high', file_refs: ['./src/rl.ts:10'] },
    { kind: 'x', title: 'Invented', explanation: 'x', severity: 'low', file_refs: ['src/nope.ts'] },
  ],
  review_focus: [
    { file: 'src/rl.ts', line: 11, reason: REASON },
    { file: 'src/rl.ts', line: 1, reason: 'old side' },
  ],
};

const BLAST: BlastRadius = {
  changed_symbols: [{ name: 'limit', file: 'src/rl.ts', kind: 'function' }],
  downstream: [],
  summary: '1 symbol',
  degraded: false,
  degraded_reason: null,
};

const SMART: SmartDiff = {
  groups: [{ role: 'core', files: [{ path: 'src/rl.ts', additions: 3, deletions: 1, finding_lines: [] }] }],
  split_suggestion: { too_big: false, total_lines: 4, proposed_splits: [] },
};

// ---------------------------------------------------------------- fakes

class FakeRepo implements BriefRepository {
  stored: PrBrief | null = null;
  saves = 0;
  async findPull(workspaceId: string, prId: string) {
    return workspaceId === WS && prId === PR_ID ? PULL : null;
  }
  async listFiles() {
    return FILES;
  }
  async getBrief() {
    return this.stored;
  }
  async saveBrief(_prId: string, brief: PrBrief) {
    this.saves++;
    this.stored = brief;
    return true;
  }
}

class FakeLlm implements LLMProvider {
  readonly id = 'openrouter' as const;
  calls: StructuredRequest<unknown>[] = [];
  constructor(private readonly answer: (req: StructuredRequest<unknown>) => Promise<unknown>) {}
  async listModels(): Promise<ModelInfo[]> {
    return [];
  }
  async complete(): Promise<CompletionResult> {
    throw new Error('not used');
  }
  async completeStructured<T>(req: StructuredRequest<T>): Promise<StructuredResult<T>> {
    this.calls.push(req as StructuredRequest<unknown>);
    const data = (await this.answer(req as StructuredRequest<unknown>)) as T;
    return { data, model: 'served-model', tokensIn: 120, tokensOut: 60, costUsd: 0.002, raw: '{}', attempts: 2 };
  }
  async embed(): Promise<number[][]> {
    return [];
  }
}

class RecordingLog implements Logger {
  infos: { obj: Record<string, unknown>; msg: string }[] = [];
  warns: { obj: Record<string, unknown>; msg: string }[] = [];
  info(obj: object, msg: string) {
    this.infos.push({ obj: obj as Record<string, unknown>, msg });
  }
  warn(obj: object, msg: string) {
    this.warns.push({ obj: obj as Record<string, unknown>, msg });
  }
}

function intentResponse(): PrIntentResponse {
  return { intent: null, stale: false, current_head_sha: HEAD };
}

function setup(over: Partial<BriefServiceDeps> = {}, answer: (req: StructuredRequest<unknown>) => Promise<unknown> = async () => GEN) {
  const repo = new FakeRepo();
  const llm = new FakeLlm(answer);
  const log = new RecordingLog();
  const resolveModel = vi.fn(async (_ws: string) => ({ provider: 'openrouter' as Provider, model: 'brief-model' }));
  const llmFactory = vi.fn(async (_p: Provider) => llm as LLMProvider);
  const service = new BriefService({
    repo,
    intent: { get: async () => intentResponse() },
    blast: { get: async () => BLAST },
    smartDiff: { get: async () => SMART },
    specs: { forBrief: async () => ({ docs: [], missingReason: 'no documents attached to enabled agents' }) },
    tokenizer: { count: (t) => Math.ceil(t.length / 4) },
    llm: llmFactory,
    resolveModel,
    log,
    now: () => new Date('2026-12-12T10:00:00.000Z'),
    ...over,
  });
  return { service, repo, llm, log, resolveModel, llmFactory };
}

afterEach(() => {
  vi.useRealTimers();
});

describe('BriefService.get (AC-27, AC-28)', () => {
  it('returns null without a stored brief and makes no model call', async () => {
    const { service, llmFactory } = setup();
    expect(await service.get(WS, PR_ID)).toEqual({ brief: null, stale: false, current_head_sha: HEAD });
    expect(llmFactory).not.toHaveBeenCalled();
  });

  it('marks a brief for an older head stale', async () => {
    const { service, repo } = setup();
    await service.generate(WS, PR_ID);
    repo.stored = { ...repo.stored!, head_sha: 'head-1' };
    expect((await service.get(WS, PR_ID)).stale).toBe(true);
  });

  it('404 for another workspace on both get and generate', async () => {
    const { service, llmFactory } = setup();
    await expect(service.get('ws-2', PR_ID)).rejects.toBeInstanceOf(NotFoundError);
    await expect(service.generate('ws-2', PR_ID)).rejects.toBeInstanceOf(NotFoundError);
    expect(llmFactory).not.toHaveBeenCalled();
  });
});

describe('BriefService.generate', () => {
  it('AC-30, AC-31: resolves the model, makes exactly one structured call with one repair attempt', async () => {
    const { service, llm, resolveModel, llmFactory } = setup();
    await service.generate(WS, PR_ID);
    expect(resolveModel).toHaveBeenCalledWith(WS);
    expect(llmFactory).toHaveBeenCalledWith('openrouter');
    expect(llm.calls).toHaveLength(1);
    const req = llm.calls[0]!;
    expect(req).toMatchObject({ model: 'brief-model', schemaName: 'BriefGeneration', maxRetries: 1, temperature: 0, maxTokens: 2000 });
    expect(req.signal).toBeInstanceOf(AbortSignal);
    // AC-32: no patch body line reaches the prompt.
    const prompt = req.messages.map((m) => m.content).join('\n');
    expect(prompt).not.toContain('PATCH-BODY-SENTINEL');
    expect(prompt).toContain('@@ -1,2 +10,3 @@ fn');
  });

  it('AC-37–AC-41: validates, stores and returns the brief with stale false', async () => {
    const { service, repo } = setup();
    const res = await service.generate(WS, PR_ID);
    expect(res.stale).toBe(false);
    expect(res.current_head_sha).toBe(HEAD);
    const brief = res.brief!;
    expect(brief).toMatchObject({
      head_sha: HEAD,
      generated_at: '2026-12-12T10:00:00.000Z',
      provider: 'openrouter',
      model: 'served-model',
      summary: SUMMARY,
      dropped: { risks: 1, review_focus: 1 },
    });
    expect(brief.risks.map((r) => r.file_refs)).toEqual([['src/rl.ts']]);
    expect(brief.review_focus).toEqual([{ file: 'src/rl.ts', line: 11, reason: REASON }]);
    expect(Object.fromEntries(brief.inputs.map((i) => [i.kind, i.status]))).toEqual({
      intent: 'missing',
      linked_issue: 'empty',
      blast: 'used',
      files: 'used',
      smart_diff: 'used',
      description: 'used',
      specs: 'missing',
    });
    expect(brief.inputs.find((i) => i.kind === 'intent')!.reason).toBe('not derived yet');
    expect(repo.stored).toEqual(brief);
  });

  it('X5: stores the resolved model when the provider reports none', async () => {
    class NoModelLlm extends FakeLlm {
      override async completeStructured<T>(req: StructuredRequest<T>): Promise<StructuredResult<T>> {
        return { ...(await super.completeStructured(req)), model: '' };
      }
    }
    const { service } = setup({ llm: async () => new NoModelLlm(async () => GEN) });
    expect((await service.generate(WS, PR_ID)).brief!.model).toBe('brief-model');
  });

  it('a failing optional source becomes a missing input, the brief still generates', async () => {
    const { service } = setup({
      blast: { get: async () => Promise.reject(new Error('index down')) },
      smartDiff: { get: async () => Promise.reject(new Error('boom')) },
      intent: { get: async () => Promise.reject(new Error('db')) },
      specs: { forBrief: async () => Promise.reject(new Error('fs')) },
    });
    const brief = (await service.generate(WS, PR_ID)).brief!;
    const k = Object.fromEntries(brief.inputs.map((i) => [i.kind, i]));
    expect(k.blast).toMatchObject({ status: 'missing', reason: 'could not be read' });
    expect(k.smart_diff).toMatchObject({ status: 'missing' });
    expect(k.intent).toMatchObject({ status: 'missing', reason: 'could not be read' });
    expect(k.specs).toMatchObject({ status: 'missing' });
  });

  it('AC-42: a failing model call → 502 with the provider/model text, nothing saved', async () => {
    const { service, repo } = setup({}, async () => {
      throw new Error('schema mismatch after repair');
    });
    const err = await service.generate(WS, PR_ID).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ExternalServiceError);
    expect(httpStatusOf(err)).toBe(502);
    expect((err as Error).message).toBe(
      'The brief model (openrouter/brief-model) did not return a valid answer. Try again or pick another model in Settings → Feature Models.',
    );
    expect(repo.saves).toBe(0);
  });

  it('AC-43: a hanging model is aborted at 60 s → 502, nothing saved', async () => {
    vi.useFakeTimers();
    let signal: AbortSignal | undefined;
    const { service, repo } = setup({}, (req) => {
      signal = req.signal;
      return new Promise(() => {});
    });
    const pending = service.generate(WS, PR_ID).catch((e: unknown) => e);
    await vi.advanceTimersByTimeAsync(59_999);
    expect(signal?.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    const err = await pending;
    expect(httpStatusOf(err)).toBe(502);
    expect(signal?.aborted).toBe(true);
    expect(repo.saves).toBe(0);
  });

  it('AC-44: two concurrent generations make one model call and share the result', async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const { service, llm } = setup({}, async () => {
      await gate;
      return GEN;
    });
    const a = service.generate(WS, PR_ID);
    const b = service.generate(WS, PR_ID);
    await vi.waitFor(() => expect(llm.calls).toHaveLength(1));
    release();
    const [ra, rb] = await Promise.all([a, b]);
    expect(ra).toBe(rb);
    expect(llm.calls).toHaveLength(1);
    // The flight is cleared: a later POST regenerates.
    await service.generate(WS, PR_ID);
    expect(llm.calls).toHaveLength(2);
  });

  it('a missing provider key surfaces as the configuration error, not a 502', async () => {
    const { service } = setup({
      llm: async () => {
        throw new Error('OPENROUTER_API_KEY missing');
      },
    });
    await expect(service.generate(WS, PR_ID)).rejects.toThrow('OPENROUTER_API_KEY missing');
  });
});

describe('AC-45 log line (X4)', () => {
  const FIELDS = ['prId', 'provider', 'model', 'tokensIn', 'tokensOut', 'costUsd', 'attempts', 'durationMs', 'inputs', 'dropped'];

  it('one `brief generated` line with exactly the AC-45 fields and no prompt or output text', async () => {
    const { service, log } = setup();
    await service.generate(WS, PR_ID);
    const lines = log.infos.filter((l) => l.msg === 'brief generated');
    expect(lines).toHaveLength(1);
    const obj = lines[0]!.obj;
    expect(Object.keys(obj).sort()).toEqual([...FIELDS].sort());
    expect(obj).toMatchObject({
      prId: PR_ID,
      provider: 'openrouter',
      model: 'served-model',
      tokensIn: 120,
      tokensOut: 60,
      costUsd: 0.002,
      attempts: 2,
      dropped: { risks: 1, review_focus: 1 },
    });
    expect(obj.inputs).toContainEqual({ kind: 'specs', status: 'missing' });
    const text = JSON.stringify(log.infos) + JSON.stringify(log.warns);
    for (const s of [TITLE, BODY, SUMMARY, REASON, 'PATCH-BODY-SENTINEL', 'no documents attached']) {
      expect(text).not.toContain(s);
    }
  });

  it('a failed generation still writes the line once', async () => {
    const { service, log } = setup({}, async () => {
      throw new Error('bad');
    });
    await service.generate(WS, PR_ID).catch(() => undefined);
    expect(log.infos.filter((l) => l.msg === 'brief generated')).toHaveLength(1);
    expect(log.infos[0]!.obj).toMatchObject({ prId: PR_ID, provider: 'openrouter', dropped: null });
  });
});
