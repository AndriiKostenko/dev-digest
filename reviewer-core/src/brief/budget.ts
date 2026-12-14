import type { BriefInputKind, SmartDiffRole } from '@devdigest/shared';
import { buildBriefPrompt, type BriefFileInput, type BriefPromptInput } from './prompt.js';

/**
 * Token budget for the brief facts message (SPEC-04 D5, AC-33).
 *
 * The rendered user message must fit `budget` tokens of the caller's tokenizer
 * (the system prompt is not counted). Inputs are cut in this order, each step
 * only while the message is still over budget:
 *   1. spec documents — whole documents from the end, then the next one clipped;
 *   2. intent source list, then the intent scope lists;
 *   3. PR description, clipped;
 *   4. blast caller list, from the end (symbol names and counts stay);
 *   5. changed-file entries with their hunk headers, by role boilerplate, docs,
 *      tests, wiring, core (unknown role last), smallest `additions + deletions`
 *      first within a role.
 * Never cut: PR title, intent summary, blast summary line, file count. When the
 * message is still over budget after step 5, it is returned as it is.
 */

export const BRIEF_FACTS_TOKEN_BUDGET = 8_000;

export type TokenCounter = (text: string) => number;

export interface FitBriefFactsResult {
  /** The input after cuts (a new object; the argument is not mutated). */
  input: BriefPromptInput;
  /** Per input kind: what was cut, for `BriefInput.reason` (status `truncated`). */
  cuts: Partial<Record<BriefInputKind, string>>;
  /** Per input kind: tokens of its section in the final facts message. */
  tokens: Partial<Record<BriefInputKind, number>>;
  /** Tokens of the final facts message. */
  totalTokens: number;
}

const ROLE_CUT_ORDER: ReadonlyArray<SmartDiffRole | null> = ['boilerplate', 'docs', 'tests', 'wiring', 'core', null];

const ELLIPSIS = '…';

function clipText(s: string, chars: number): string {
  return chars >= s.length ? s : `${s.slice(0, Math.max(0, chars))}${ELLIPSIS}`;
}

/** Largest n in [lo, hi] with ok(n) true, given ok is monotone (true … true false … false); lo - 1 if none. */
function maxFitting(lo: number, hi: number, ok: (n: number) => boolean): number {
  let best = lo - 1;
  while (lo <= hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (ok(mid)) {
      best = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return best;
}

/** Files in the order they are cut (first element is cut first). */
function fileCutOrder(files: BriefFileInput[]): BriefFileInput[] {
  const rank = (f: BriefFileInput) => ROLE_CUT_ORDER.indexOf(f.role);
  return files
    .map((f, i) => ({ f, i }))
    .sort((a, b) => rank(a.f) - rank(b.f) || a.f.additions + a.f.deletions - (b.f.additions + b.f.deletions) || a.i - b.i)
    .map((x) => x.f);
}

export function fitBriefFacts(
  original: BriefPromptInput,
  count: TokenCounter,
  budget: number = BRIEF_FACTS_TOKEN_BUDGET,
): FitBriefFactsResult {
  let input: BriefPromptInput = {
    ...original,
    totalFiles: Math.max(original.totalFiles ?? original.files.length, original.files.length),
    blast: original.blast
      ? {
          ...original.blast,
          totalCallers: Math.max(original.blast.totalCallers ?? original.blast.callers.length, original.blast.callers.length),
        }
      : null,
  };
  const cuts: Partial<Record<BriefInputKind, string>> = {};
  const measure = (i: BriefPromptInput) => count(buildBriefPrompt(i).facts);
  const fits = (i: BriefPromptInput) => measure(i) <= budget;

  // 1. Spec documents: keep the longest fitting prefix, then clip the next one into the space left.
  if (!fits(input) && input.specs.length > 0) {
    const docs = input.specs;
    const withDocs = (n: number) => ({ ...input, specs: docs.slice(0, n) });
    const kept = Math.max(0, maxFitting(0, docs.length, (n) => fits(withDocs(n))));
    let specs = docs.slice(0, kept);
    let clipped: string | null = null;
    const next = docs[kept];
    if (next) {
      const chars = maxFitting(1, next.text.length, (c) =>
        fits({ ...input, specs: [...specs, { ...next, text: clipText(next.text, c) }] }),
      );
      if (chars >= 1) {
        specs = [...specs, { ...next, text: clipText(next.text, chars) }];
        clipped = next.path;
      }
    }
    input = { ...input, specs };
    const dropped = docs.length - specs.length;
    const parts: string[] = [];
    if (dropped > 0) parts.push(`${dropped} of ${docs.length} document(s) dropped`);
    if (clipped !== null) parts.push(`${clipped} clipped`);
    cuts.specs = parts.join('; ');
  }

  // 2. Intent source list, then scope lists (the summary stays).
  if (!fits(input) && input.intent) {
    const intent = input.intent;
    const parts: string[] = [];
    if (intent.sources.length > 0) {
      input = { ...input, intent: { ...intent, sources: [] } };
      parts.push('source list');
    }
    if (!fits(input) && (intent.inScope.length > 0 || intent.outOfScope.length > 0)) {
      input = { ...input, intent: { ...input.intent!, inScope: [], outOfScope: [] } };
      parts.push('scope lists');
    }
    if (parts.length > 0) cuts.intent = `${parts.join(' and ')} cut`;
  }

  // 3. PR description, clipped.
  if (!fits(input) && input.description && input.description.trim().length > 0) {
    const text = input.description;
    const chars = maxFitting(0, text.length, (c) => fits({ ...input, description: clipText(text, c) }));
    const keep = Math.max(0, chars);
    input = { ...input, description: keep > 0 ? clipText(text, keep) : null };
    cuts.description = keep > 0 ? `clipped to ${keep} of ${text.length} characters` : 'dropped';
  }

  // 4. Blast callers, from the end.
  if (!fits(input) && input.blast && input.blast.callers.length > 0) {
    const blast = input.blast;
    const withCallers = (n: number) => ({ ...input, blast: { ...blast, callers: blast.callers.slice(0, n) } });
    const kept = Math.max(0, maxFitting(0, blast.callers.length, (n) => fits(withCallers(n))));
    input = withCallers(kept);
    cuts.blast = `${blast.callers.length - kept} of ${blast.totalCallers ?? blast.callers.length} caller(s) cut`;
  }

  // 5. Changed-file entries, least important first; the rest keep their order.
  if (!fits(input) && input.files.length > 0) {
    const files = input.files;
    const order = fileCutOrder(files);
    const withoutFirst = (n: number) => {
      const removed = new Set(order.slice(0, n));
      return { ...input, files: files.filter((f) => !removed.has(f)) };
    };
    // Most files kept that fit, i.e. fewest removed (all removed when none fits).
    const kept = Math.max(0, maxFitting(0, files.length, (k) => fits(withoutFirst(files.length - k))));
    const removedCount = files.length - kept;
    const removed = order.slice(0, removedCount);
    input = withoutFirst(removedCount);
    cuts.files = `${removedCount} of ${input.totalFiles} file(s) not listed`;
    if (removed.some((f) => f.role !== null || f.findingLines.length > 0)) {
      cuts.smart_diff = 'roles and finding lines of unlisted files cut';
    }
  }

  const prompt = buildBriefPrompt(input);
  const tokens: Partial<Record<BriefInputKind, number>> = {};
  for (const s of prompt.sections) {
    if (s.kind === 'title') continue;
    tokens[s.kind] = (tokens[s.kind] ?? 0) + count(s.text);
  }
  return { input, cuts, tokens, totalTokens: count(prompt.facts) };
}
