import type { CSSProperties } from "react";
import type { deltaDirection } from "@/lib/eval-format";
import type { DiffOp } from "./helpers";

type DeltaDirection = ReturnType<typeof deltaDirection>;
/** Whether a rise is an improvement (ratios) or a regression (cost). */
export type DeltaTone = "higherIsBetter" | "lowerIsBetter";

const GOOD = "var(--ok)";
const BAD = "var(--crit)";

const DIFF_LINE: Record<DiffOp, CSSProperties> = {
  same: { color: "var(--text-secondary)" },
  del: { color: "var(--crit)", background: "color-mix(in srgb, var(--crit) 12%, transparent)" },
  add: { color: "var(--ok)", background: "color-mix(in srgb, var(--ok) 12%, transparent)" },
};

export const s = {
  body: { padding: "16px 24px", display: "flex", flexDirection: "column", gap: 16 } satisfies CSSProperties,
  muted: { fontSize: 13, color: "var(--text-muted)", margin: 0 } satisfies CSSProperties,
  error: { fontSize: 13, color: "var(--crit)", margin: 0 } satisfies CSSProperties,
  warning: {
    fontSize: 13,
    color: "var(--warn)",
    border: "1px solid var(--warn)",
    borderRadius: 8,
    padding: "10px 12px",
    margin: 0,
  } satisfies CSSProperties,
  grid: { display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))", gap: 12 } satisfies CSSProperties,
  card: {
    background: "var(--bg-surface)",
    border: "1px solid var(--border)",
    borderRadius: 8,
    padding: "12px 14px",
    display: "flex",
    flexDirection: "column",
    gap: 6,
  } satisfies CSSProperties,
  label: {
    fontSize: 11,
    fontWeight: 700,
    letterSpacing: "0.07em",
    textTransform: "uppercase",
    color: "var(--text-muted)",
  } satisfies CSSProperties,
  valueRow: { display: "flex", alignItems: "baseline", gap: 8, flexWrap: "wrap" } satisfies CSSProperties,
  oldValue: { fontSize: 14, color: "var(--text-muted)" } satisfies CSSProperties,
  newValue: { fontSize: 22, fontWeight: 700, color: "var(--text-primary)" } satisfies CSSProperties,
  delta: (dir: DeltaDirection, tone: DeltaTone): CSSProperties => {
    const up = tone === "higherIsBetter" ? GOOD : BAD;
    const down = tone === "higherIsBetter" ? BAD : GOOD;
    const color = dir === "up" ? up : dir === "down" ? down : "var(--text-muted)";
    return { fontSize: 13, fontWeight: 600, color };
  },
  sectionLabel: {
    fontSize: 11,
    fontWeight: 700,
    letterSpacing: "0.05em",
    textTransform: "uppercase",
    color: "var(--text-muted)",
    margin: "0 0 6px",
  } satisfies CSSProperties,
  legend: { display: "flex", gap: 16, fontSize: 12, color: "var(--text-muted)", marginBottom: 6 } satisfies CSSProperties,
  diff: {
    margin: 0,
    padding: "10px 12px",
    border: "1px solid var(--border)",
    borderRadius: 8,
    background: "var(--bg-surface)",
    fontSize: 12.5,
    lineHeight: 1.6,
    maxHeight: 320,
    overflow: "auto",
    whiteSpace: "pre-wrap",
    wordBreak: "break-word",
  } satisfies CSSProperties,
  diffLine: (op: DiffOp): CSSProperties => ({ display: "block", ...DIFF_LINE[op] }),
  list: { margin: 0, paddingLeft: 18, fontSize: 13, color: "var(--text-secondary)" } satisfies CSSProperties,
} as const;
