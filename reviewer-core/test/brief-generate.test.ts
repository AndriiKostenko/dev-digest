import { describe, it, expect, vi, afterEach } from 'vitest';
import type { LLMProvider, StructuredRequest, StructuredResult } from '@devdigest/shared';
import { MockLLMProvider } from '../../server/src/adapters/mocks.js';
import { BriefTimeoutError, generateBrief } from '../src/index.js';

const generation = {
  summary: 'Adds a rate limiter.',
  risks: [{ kind: 'security', title: 'Bypass', explanation: 'Header spoofing', severity: 'high', file_refs: ['a.ts'] }],
  review_focus: [{ file: 'a.ts', line: 3, reason: 'Key derivation' }],
};

const messages = [
  { role: 'system' as const, content: 'sys' },
  { role: 'user' as const, content: 'facts' },
];

/** An LLM whose structured call never settles; records the request it got. */
function hangingLlm() {
  const calls: StructuredRequest<unknown>[] = [];
  const llm = {
    id: 'openai',
    completeStructured: (req: StructuredRequest<unknown>) => {
      calls.push(req);
      return new Promise<StructuredResult<unknown>>(() => {});
    },
  } as unknown as LLMProvider;
  return { llm, calls };
}

describe('generateBrief', () => {
  afterEach(() => vi.useRealTimers());

  it('makes one structured call: BriefGeneration, temperature 0, one repair, 2,000 max tokens, a signal (AC-31)', async () => {
    const llm = new MockLLMProvider('openai', { structuredBySchema: { BriefGeneration: generation } });
    const res = await generateBrief({ llm, model: 'openai/gpt-4.1', messages });

    expect(llm.calls).toHaveLength(1);
    const req = llm.calls[0]!.req as StructuredRequest<unknown>;
    expect(req.schemaName).toBe('BriefGeneration');
    expect(req.model).toBe('openai/gpt-4.1');
    expect(req.temperature).toBe(0);
    expect(req.maxRetries).toBe(1);
    expect(req.maxTokens).toBe(2000);
    expect(req.messages).toEqual(messages);
    expect(req.signal).toBeInstanceOf(AbortSignal);
    expect(req.signal!.aborted).toBe(false);
    expect(req.requireParameters).toBeUndefined();
    expect(res.data).toEqual(generation);
    expect(res).toMatchObject({ model: 'openai/gpt-4.1', tokensIn: 100, tokensOut: 50 });
  });

  it('clears its timer on success', async () => {
    vi.useFakeTimers();
    const llm = new MockLLMProvider('openai', { structuredBySchema: { BriefGeneration: generation } });
    await generateBrief({ llm, model: 'm', messages });
    expect(vi.getTimerCount()).toBe(0);
  });

  it('aborts the call and rejects with BriefTimeoutError after 60 s (AC-43)', async () => {
    vi.useFakeTimers();
    const { llm, calls } = hangingLlm();
    const p = generateBrief({ llm, model: 'm', messages });
    const assertion = expect(p).rejects.toBeInstanceOf(BriefTimeoutError);

    await vi.advanceTimersByTimeAsync(59_999);
    expect(calls[0]!.signal!.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await assertion;
    await expect(p).rejects.toMatchObject({ name: 'BriefTimeoutError' });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.signal!.aborted).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('passes a model error through and clears the timer', async () => {
    vi.useFakeTimers();
    const llm = {
      id: 'openai',
      completeStructured: async () => {
        throw new Error('schema validation failed');
      },
    } as unknown as LLMProvider;
    await expect(generateBrief({ llm, model: 'm', messages })).rejects.toThrow('schema validation failed');
    expect(vi.getTimerCount()).toBe(0);
  });
});
