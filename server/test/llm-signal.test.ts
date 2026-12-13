import { describe, it, expect, vi } from 'vitest';
import { z } from 'zod';
import { OpenAIProvider } from '../src/adapters/llm/openai.js';
import { AnthropicProvider } from '../src/adapters/llm/anthropic.js';

/**
 * AC-43: the structured call passes the caller's AbortSignal to the SDK and
 * never starts another attempt once the signal is aborted.
 */
const Schema = z.object({ ok: z.boolean() });

function req(signal?: AbortSignal) {
  return {
    model: 'gpt-4o-mini',
    schema: Schema,
    schemaName: 'Probe',
    messages: [{ role: 'user' as const, content: 'hi' }],
    maxRetries: 1,
    ...(signal ? { signal } : {}),
  };
}

function openaiWith(create: ReturnType<typeof vi.fn>): OpenAIProvider {
  const p = new OpenAIProvider('test-key');
  (p as unknown as { client: unknown }).client = { chat: { completions: { create } } };
  return p;
}

function anthropicWith(create: ReturnType<typeof vi.fn>): AnthropicProvider {
  const p = new AnthropicProvider('test-key');
  (p as unknown as { client: unknown }).client = { messages: { create } };
  return p;
}

const openaiOk = {
  choices: [{ message: { content: '{"ok":true}' } }],
  usage: { prompt_tokens: 1, completion_tokens: 1 },
};
const openaiBad = {
  choices: [{ message: { content: 'not json' } }],
  usage: { prompt_tokens: 1, completion_tokens: 1 },
};
const anthropicOk = {
  content: [{ type: 'tool_use', id: 't', name: 'Probe', input: { ok: true } }],
  usage: { input_tokens: 1, output_tokens: 1 },
};
const anthropicBad = {
  content: [{ type: 'tool_use', id: 't', name: 'Probe', input: { ok: 'nope' } }],
  usage: { input_tokens: 1, output_tokens: 1 },
};

describe('OpenAIProvider.completeStructured signal', () => {
  it('passes the signal as the SDK request option', async () => {
    const create = vi.fn().mockResolvedValue(openaiOk);
    const ctrl = new AbortController();
    const res = await openaiWith(create).completeStructured(req(ctrl.signal));
    expect(res.data).toEqual({ ok: true });
    expect(create).toHaveBeenCalledTimes(1);
    expect(create.mock.calls[0]![1]).toEqual({ signal: ctrl.signal });
  });

  it('makes no call when the signal is already aborted', async () => {
    const create = vi.fn().mockResolvedValue(openaiOk);
    const ctrl = new AbortController();
    ctrl.abort();
    await expect(openaiWith(create).completeStructured(req(ctrl.signal))).rejects.toThrow();
    expect(create).not.toHaveBeenCalled();
  });

  it('does not reprompt after the signal is aborted mid-call', async () => {
    const ctrl = new AbortController();
    const create = vi.fn().mockImplementation(async () => {
      ctrl.abort();
      return openaiBad;
    });
    await expect(openaiWith(create).completeStructured(req(ctrl.signal))).rejects.toThrow();
    expect(create).toHaveBeenCalledTimes(1);
  });

  it('does not retry an AbortError thrown by the SDK', async () => {
    const ctrl = new AbortController();
    const abortErr = Object.assign(new Error('Request was aborted.'), { name: 'AbortError' });
    const create = vi.fn().mockImplementation(async () => {
      ctrl.abort();
      throw abortErr;
    });
    await expect(openaiWith(create).completeStructured(req(ctrl.signal))).rejects.toBe(abortErr);
    expect(create).toHaveBeenCalledTimes(1);
  });
});

describe('AnthropicProvider.completeStructured signal', () => {
  it('passes the signal as the SDK request option', async () => {
    const create = vi.fn().mockResolvedValue(anthropicOk);
    const ctrl = new AbortController();
    const res = await anthropicWith(create).completeStructured(req(ctrl.signal));
    expect(res.data).toEqual({ ok: true });
    expect(create).toHaveBeenCalledTimes(1);
    expect(create.mock.calls[0]![1]).toEqual({ signal: ctrl.signal });
  });

  it('makes no call when the signal is already aborted', async () => {
    const create = vi.fn().mockResolvedValue(anthropicOk);
    const ctrl = new AbortController();
    ctrl.abort();
    await expect(anthropicWith(create).completeStructured(req(ctrl.signal))).rejects.toThrow();
    expect(create).not.toHaveBeenCalled();
  });

  it('does not reprompt after the signal is aborted mid-call', async () => {
    const ctrl = new AbortController();
    const create = vi.fn().mockImplementation(async () => {
      ctrl.abort();
      return anthropicBad;
    });
    await expect(anthropicWith(create).completeStructured(req(ctrl.signal))).rejects.toThrow();
    expect(create).toHaveBeenCalledTimes(1);
  });

  it('does not retry an AbortError thrown by the SDK', async () => {
    const ctrl = new AbortController();
    const abortErr = Object.assign(new Error('Request was aborted.'), { name: 'AbortError' });
    const create = vi.fn().mockImplementation(async () => {
      ctrl.abort();
      throw abortErr;
    });
    await expect(anthropicWith(create).completeStructured(req(ctrl.signal))).rejects.toBe(
      abortErr,
    );
    expect(create).toHaveBeenCalledTimes(1);
  });
});

describe('without a signal', () => {
  it('still calls the SDK once with an undefined signal option', async () => {
    const create = vi.fn().mockResolvedValue(openaiOk);
    await openaiWith(create).completeStructured(req());
    expect(create).toHaveBeenCalledTimes(1);
    expect(create.mock.calls[0]![1]).toEqual({ signal: undefined });
  });
});
