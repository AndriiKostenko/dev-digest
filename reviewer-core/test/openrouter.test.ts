/** OpenRouterProvider request body + model listing (M3, S5). No network: the SDK client is stubbed. */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { z } from 'zod';
import { OpenRouterProvider } from '../src/index.js';

const Schema = z.object({ ok: z.boolean() });

function stubbed(id: 'openai' | 'openrouter' = 'openrouter') {
  const provider = new OpenRouterProvider('test-key', { id });
  const create = vi.fn(async () => ({
    choices: [{ message: { content: '{"ok":true}' } }],
    usage: { prompt_tokens: 3, completion_tokens: 2, cost: 0.0001 },
  }));
  // Test-only: replace the private OpenAI client so no request leaves the process.
  (provider as unknown as { client: unknown }).client = { chat: { completions: { create } } };
  return { provider, create };
}

const req = { model: 'm', schema: Schema, schemaName: 'X', messages: [{ role: 'user' as const, content: 'hi' }] };

describe('OpenRouterProvider.completeStructured body', () => {
  it('sends provider.require_parameters only when the request opts in', async () => {
    const { provider, create } = stubbed();
    await provider.completeStructured({ ...req, requireParameters: true });
    expect(create.mock.calls[0]![0]).toMatchObject({ provider: { require_parameters: true } });
  });

  it('does not send it by default (not global)', async () => {
    const { provider, create } = stubbed();
    await provider.completeStructured(req);
    expect(create.mock.calls[0]![0]).not.toHaveProperty('provider');
  });

  it('never sends it to a non-OpenRouter endpoint', async () => {
    const { provider, create } = stubbed('openai');
    await provider.completeStructured({ ...req, requireParameters: true });
    expect(create.mock.calls[0]![0]).not.toHaveProperty('provider');
  });
});

describe('OpenRouterProvider.completeStructured abort signal', () => {
  it('passes the request signal to the SDK as a request option', async () => {
    const { provider, create } = stubbed();
    const controller = new AbortController();
    await provider.completeStructured({ ...req, signal: controller.signal });
    const call = create.mock.calls[0] as unknown as [unknown, { signal?: AbortSignal } | undefined];
    expect(call[1]).toEqual({ signal: controller.signal });
  });

  it('sends no request options without a signal', async () => {
    const { provider, create } = stubbed();
    await provider.completeStructured(req);
    const call = create.mock.calls[0] as unknown as [unknown, unknown];
    expect(call[1]).toBeUndefined();
  });

  it('starts no repair attempt once the signal is aborted', async () => {
    const { provider, create } = stubbed();
    const controller = new AbortController();
    // First answer fails the schema; the signal is aborted before the repair attempt.
    create.mockImplementationOnce(async () => {
      controller.abort();
      return { choices: [{ message: { content: '{"ok":"no"}' } }], usage: { prompt_tokens: 1, completion_tokens: 1, cost: 0 } };
    });
    await expect(
      provider.completeStructured({ ...req, maxRetries: 1, signal: controller.signal }),
    ).rejects.toThrow();
    expect(create).toHaveBeenCalledTimes(1);
  });

  it('makes no call when the signal is already aborted', async () => {
    const { provider, create } = stubbed();
    const controller = new AbortController();
    controller.abort();
    await expect(provider.completeStructured({ ...req, signal: controller.signal })).rejects.toThrow();
    expect(create).not.toHaveBeenCalled();
  });
});

describe('OpenRouterProvider.listModels structured_output', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('maps supported_parameters → structured_output (true / false / unknown)', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        status: 200,
        json: async () => ({
          data: [
            { id: 'a', pricing: { prompt: '0.0000001', completion: '0.0000004' }, supported_parameters: ['tools', 'structured_outputs'] },
            { id: 'b', pricing: { prompt: '0.0000001', completion: '0.0000005' }, supported_parameters: ['tools'] },
            { id: 'c', pricing: { prompt: '0.0000001', completion: '0.0000006' } },
          ],
        }),
      })),
    );
    const models = await new OpenRouterProvider('k').listModels();
    expect(models.map((m) => [m.id, m.structured_output])).toEqual([
      ['a', true],
      ['b', false],
      ['c', null],
    ]);
  });
});
