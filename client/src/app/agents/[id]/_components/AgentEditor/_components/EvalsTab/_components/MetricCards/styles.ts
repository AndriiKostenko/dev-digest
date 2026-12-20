import type { CSSProperties } from "react";
import type { deltaDirection } from "@/lib/eval-format";

type DeltaDirection = ReturnType<typeof deltaDirection>;

const DELTA_COLOR: Record<DeltaDirection, string> = {
  up: "var(--ok)",
  down: "var(--crit)",
  flat: "var(--text-muted)",
};

export const s = {
  grid: {
    display: "grid",
    gridTemplateColumns: "repeat(4, minmax(0, 1fr))",
    gap: 12,
  } satisfies CSSProperties,
  card: {
    background: "var(--bg-elevated)",
    border: "1px solid var(--border)",
    borderRadius: 8,
    padding: "14px 16px",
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
  valueRow: { display: "flex", alignItems: "baseline", gap: 8 } satisfies CSSProperties,
  value: { fontSize: 26, fontWeight: 700, color: "var(--text-primary)" } satisfies CSSProperties,
  delta: (dir: DeltaDirection): CSSProperties => ({ fontSize: 13, fontWeight: 600, color: DELTA_COLOR[dir] }),
  sub: { fontSize: 12, color: "var(--text-muted)" } satisfies CSSProperties,
  scope: { fontSize: 12, color: "var(--warn)", marginTop: 8 } satisfies CSSProperties,
  empty: { fontSize: 13, color: "var(--text-muted)" } satisfies CSSProperties,
} as const;
