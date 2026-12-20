/**
 * Display formatters for eval metrics (SPEC-05), shared by the Evals tab, the compare view and
 * the Eval Dashboard so one value always reads the same.
 *
 *   formatRatio(null)        → "—"          (0/0 ratio: never shown as 0 % or 100 %, AC-38)
 *   formatRatio(0.825)       → "83%"
 *   signedDelta(0.04)        → "▲ +4pt"     (arrow + sign, not colour alone, AC-43)
 *   signedDelta(-1, "count") → "▼ -1"
 *   shortHash("ab12cd34ef")  → "ab12cd34"   (AC-47)
 *   formatCost(0.23, false)  → "≥$0.230"    (some case cost unknown, AC-27)
 */
import { formatCost as formatUsd } from "./format-cost";

const DASH = "—";
const SHORT_HASH_LEN = 8;

export type DeltaUnit = "ratio" | "count" | "usd";

const usable = (v: number | null | undefined): v is number => v != null && Number.isFinite(v);

/** A 0–1 ratio as a whole percentage; `null` (0/0) → "—". */
export function formatRatio(ratio: number | null | undefined): string {
  if (!usable(ratio)) return DASH;
  return `${Math.round(ratio * 100)}%`;
}

/** The direction of a delta, for the arrow glyph and any colour (never colour alone). */
export function deltaDirection(delta: number | null | undefined): "up" | "down" | "flat" {
  if (!usable(delta) || delta === 0) return "flat";
  return delta > 0 ? "up" : "down";
}

const ARROW = { up: "▲", down: "▼", flat: "→" } as const;

function magnitude(abs: number, unit: DeltaUnit): string {
  if (unit === "ratio") return `${Math.round(abs * 100)}pt`;
  if (unit === "usd") return formatUsd(abs);
  return String(abs);
}

/**
 * A signed delta with an arrow glyph: ratios in percentage points, counts as integers, costs in USD.
 * `null` (either side unknown) → "—". A delta that rounds to zero reads "→ ±0pt".
 */
export function signedDelta(delta: number | null | undefined, unit: DeltaUnit = "ratio"): string {
  if (!usable(delta)) return DASH;
  const text = magnitude(Math.abs(delta), unit);
  const rounded = unit === "ratio" ? Math.round(Math.abs(delta) * 100) : Math.abs(delta);
  if (rounded === 0) return `${ARROW.flat} ±${text}`;
  const dir = deltaDirection(delta);
  return `${ARROW[dir]} ${delta > 0 ? "+" : "-"}${text}`;
}

/** The first 8 characters of a sha256 (prompt or dataset hash). */
export function shortHash(hash: string | null | undefined): string {
  if (!hash) return DASH;
  return hash.slice(0, SHORT_HASH_LEN);
}

/** Run cost; prefixed with "≥" when at least one case cost is unknown (`cost_complete: false`). */
export function formatCost(usd: number | null | undefined, complete: boolean): string {
  const text = formatUsd(usd);
  if (text === DASH || complete) return text;
  return `≥${text}`;
}
