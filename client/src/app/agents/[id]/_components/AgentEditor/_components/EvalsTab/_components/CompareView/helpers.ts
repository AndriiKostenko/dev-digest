/* Pure helpers for the compare view (SPEC-05, AC-50, AC-56): a line diff of two system prompts
   and whether the scored-case counts need to be shown. */
import type { EvalRunSummary } from "@devdigest/shared";

export type DiffOp = "same" | "del" | "add";

export interface DiffLine {
  op: DiffOp;
  text: string;
}

/** Text prefix per op, so removed and added lines never rely on colour alone (AC-50). */
export const DIFF_PREFIX: Record<DiffOp, string> = { same: "  ", del: "- ", add: "+ " };

/** Above this many LCS cells the diff falls back to "all old removed, all new added". */
const LCS_MAX_CELLS = 4_000_000;

const splitLines = (text: string): string[] => (text === "" ? [] : text.replace(/\r\n/g, "\n").split("\n"));

/**
 * Line diff of two prompts via the longest common subsequence: common lines are `same`,
 * lines only in `base` are `del`, lines only in `head` are `add`. Removed lines come before the
 * added lines that replace them. Very large inputs skip the LCS table and return a full replace.
 */
export function linePromptDiff(base: string, head: string): DiffLine[] {
  const a = splitLines(base);
  const b = splitLines(head);
  const n = a.length;
  const m = b.length;
  if ((n + 1) * (m + 1) > LCS_MAX_CELLS) {
    return [...a.map((text) => ({ op: "del" as const, text })), ...b.map((text) => ({ op: "add" as const, text }))];
  }

  // lcs[i][j] = LCS length of a[i..] and b[j..], filled from the end.
  const width = m + 1;
  const lcs = new Uint32Array((n + 1) * width);
  const at = (i: number, j: number): number => lcs[i * width + j] ?? 0;
  const lineA = (i: number): string => a[i] ?? "";
  const lineB = (j: number): string => b[j] ?? "";
  for (let i = n - 1; i >= 0; i -= 1) {
    for (let j = m - 1; j >= 0; j -= 1) {
      lcs[i * width + j] = lineA(i) === lineB(j) ? at(i + 1, j + 1) + 1 : Math.max(at(i + 1, j), at(i, j + 1));
    }
  }

  const out: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (lineA(i) === lineB(j)) {
      out.push({ op: "same", text: lineA(i) });
      i += 1;
      j += 1;
    } else if (at(i + 1, j) >= at(i, j + 1)) {
      out.push({ op: "del", text: lineA(i) });
      i += 1;
    } else {
      out.push({ op: "add", text: lineB(j) });
      j += 1;
    }
  }
  for (; i < n; i += 1) out.push({ op: "del", text: lineA(i) });
  for (; j < m; j += 1) out.push({ op: "add", text: lineB(j) });
  return out;
}

/** Scored counts are shown when either compared run is `partial` (AC-56). */
export function showScoredCounts(base: Pick<EvalRunSummary, "status">, head: Pick<EvalRunSummary, "status">): boolean {
  return base.status === "partial" || head.status === "partial";
}
