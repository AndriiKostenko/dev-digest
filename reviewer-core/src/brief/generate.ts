import type { BriefGeneration, ChatMessage, LLMProvider } from '@devdigest/shared';
import { BriefGeneration as BriefGenerationSchema } from '@devdigest/shared';

/**
 * generateBrief — one structured call that writes the PR brief (SPEC-04).
 *
 * The call gets one repair attempt (AC-31), `maxTokens` 2,000 and a hard
 * deadline (AC-43): a timer aborts the request through the `signal` it passes
 * to the provider (so the paid call and its retries stop) and rejects with
 * `BriefTimeoutError`. The output schema is types only; the server validates
 * files and lines and caps the result.
 */

export const BRIEF_TIMEOUT_MS = 60_000;
export const BRIEF_MAX_TOKENS = 2_000;
export const BRIEF_MAX_RETRIES = 1;

export class BriefTimeoutError extends Error {
  constructor(readonly timeoutMs: number) {
    super(`The brief model did not answer within ${Math.round(timeoutMs / 1000)} s`);
    this.name = 'BriefTimeoutError';
  }
}

export interface GenerateBriefArgs {
  llm: LLMProvider;
  model: string;
  /** From `buildBriefPrompt` (after `fitBriefFacts`). */
  messages: ChatMessage[];
  timeoutMs?: number;
  maxTokens?: number;
  /** OpenRouter session id (optional dashboard grouping). */
  sessionId?: string;
}

export interface GenerateBriefResult {
  data: BriefGeneration;
  model: string;
  tokensIn: number;
  tokensOut: number;
  costUsd: number | null;
  attempts: number;
}

export async function generateBrief(args: GenerateBriefArgs): Promise<GenerateBriefResult> {
  const timeoutMs = args.timeoutMs ?? BRIEF_TIMEOUT_MS;
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new BriefTimeoutError(timeoutMs));
    }, timeoutMs);
  });

  try {
    const res = await Promise.race([
      args.llm.completeStructured<BriefGeneration>({
        model: args.model,
        schema: BriefGenerationSchema,
        schemaName: 'BriefGeneration',
        messages: args.messages,
        temperature: 0,
        maxTokens: args.maxTokens ?? BRIEF_MAX_TOKENS,
        maxRetries: BRIEF_MAX_RETRIES,
        signal: controller.signal,
        ...(args.sessionId ? { sessionId: args.sessionId } : {}),
      }),
      deadline,
    ]);
    return {
      data: res.data,
      model: res.model,
      tokensIn: res.tokensIn,
      tokensOut: res.tokensOut,
      costUsd: res.costUsd,
      attempts: res.attempts,
    };
  } finally {
    clearTimeout(timer);
  }
}
