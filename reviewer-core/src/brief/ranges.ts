import { hunkHeadersFromPatch } from '../intent/hunk-headers.js';

/**
 * New-side line ranges of a patch, from its hunk headers only (D7).
 *
 * A hunk `@@ -a,b +c,d @@` covers new-side lines `c … c+d−1`; `d` omitted means
 * 1 line and `d = 0` means an empty range (a pure deletion), which is skipped.
 * Every header counts (no 5-header cap as in the intent prompt).
 */

/** Inclusive range of new-side line numbers. */
export interface LineRange {
  start: number;
  end: number;
}

const NEW_SIDE = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/;

export function newSideRanges(patch: string | null | undefined): LineRange[] {
  const headers = hunkHeadersFromPatch(patch, { maxHeaders: Infinity, maxChars: Infinity });
  const out: LineRange[] = [];
  for (const h of headers) {
    const m = NEW_SIDE.exec(h);
    if (!m) continue;
    const start = Number(m[1]);
    const count = m[2] === undefined ? 1 : Number(m[2]);
    if (count === 0) continue;
    out.push({ start, end: start + count - 1 });
  }
  return out;
}
