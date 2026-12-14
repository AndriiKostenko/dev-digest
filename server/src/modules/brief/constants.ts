import { BRIEF_FACTS_TOKEN_BUDGET, BRIEF_TIMEOUT_MS } from '@devdigest/reviewer-core';

/**
 * PR brief limits (SPEC-04). Output caps are applied in code, never in the Zod
 * schema sent to the model (server INSIGHTS, D6).
 */

/** D6: summary length. */
export const SUMMARY_MAX_CHARS = 600;
/** D6: risks kept, in model order. */
export const MAX_RISKS = 8;
export const RISK_KIND_MAX_CHARS = 40;
export const RISK_TITLE_MAX_CHARS = 120;
export const RISK_EXPLANATION_MAX_CHARS = 400;
export const MAX_RISK_FILE_REFS = 5;
/** D6: review focus items kept, in model order. */
export const MAX_REVIEW_FOCUS = 10;
export const FOCUS_REASON_MAX_CHARS = 200;

/** D5: tokens of the rendered facts message (server tokenizer). */
export const FACT_BUDGET = BRIEF_FACTS_TOKEN_BUDGET;
/** AC-43: the model call is aborted after this many milliseconds. */
export const TIMEOUT_MS = BRIEF_TIMEOUT_MS;

/** Reasons recorded on `BriefInput` (shown under "Built without full data"). */
export const INPUT_REASONS = {
  intentNotDerived: 'not derived yet',
  intentOlderHead: 'derived for an older head',
  blastNoSymbols: 'no changed symbols',
  blastDegraded: 'index incomplete',
  unreadable: 'could not be read',
} as const;

/** AC-42: the 502 message. */
export function briefFailureMessage(provider: string, model: string): string {
  return `The brief model (${provider}/${model}) did not return a valid answer. Try again or pick another model in Settings → Feature Models.`;
}
