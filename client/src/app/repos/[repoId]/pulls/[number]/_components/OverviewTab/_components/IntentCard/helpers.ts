import type { IntentConfidence, IntentSourceStatus } from "@devdigest/shared";
import { ApiError } from "@/lib/api";
import { CONFIDENCE_TONE, SOURCE_STATUS_TONE, type Tone } from "./constants";

export function confidenceTone(confidence: IntentConfidence): Tone {
  return CONFIDENCE_TONE[confidence];
}

export function sourceStatusTone(status: IntentSourceStatus): Tone {
  return SOURCE_STATUS_TONE[status];
}

/**
 * Message to show when deriving failed: the API error envelope's message (already
 * sanitized by the server, e.g. "OPENROUTER_API_KEY is not configured"), or null for
 * anything else so the caller falls back to a generic text.
 */
export function deriveErrorMessage(error: unknown): string | null {
  return error instanceof ApiError && error.message ? error.message : null;
}
