import type { CSSProperties } from "react";
import type { EvalRunStatus } from "@devdigest/shared";

const STATUS_COLOR: Record<EvalRunStatus, string> = {
  running: "var(--accent)",
  completed: "var(--ok)",
  partial: "var(--warn)",
  failed: "var(--crit)",
};

// `satisfies`, not a `CSSProperties` annotation: spreading an annotated object into `s` trips TS2742.
const cell = {
  padding: "10px 12px",
  borderBottom: "1px solid var(--border)",
  textAlign: "left",
  whiteSpace: "nowrap",
} as const satisfies CSSProperties;

export const s = {
  page: { padding: "28px 40px", display: "flex", flexDirection: "column", gap: 28, maxWidth: 1200 } satisfies CSSProperties,
  h1: { fontSize: 24, fontWeight: 700, margin: 0, color: "var(--text-primary)" } satisfies CSSProperties,
  subtitle: { fontSize: 14, color: "var(--text-secondary)", margin: "4px 0 0" } satisfies CSSProperties,
  muted: { fontSize: 13, color: "var(--text-muted)", margin: 0 } satisfies CSSProperties,
  empty: {
    fontSize: 14,
    color: "var(--text-secondary)",
    border: "1px dashed var(--border)",
    borderRadius: 8,
    padding: "24px 20px",
    margin: 0,
  } satisfies CSSProperties,
  tableWrap: {
    border: "1px solid var(--border)",
    borderRadius: 8,
    overflow: "auto",
    background: "var(--bg-surface)",
  } satisfies CSSProperties,
  table: { width: "100%", borderCollapse: "collapse", fontSize: 13 } satisfies CSSProperties,
  th: {
    ...cell,
    fontSize: 11,
    fontWeight: 700,
    letterSpacing: "0.05em",
    textTransform: "uppercase",
    color: "var(--text-muted)",
  } satisfies CSSProperties,
  td: { ...cell, color: "var(--text-secondary)" } satisfies CSSProperties,
  row: { cursor: "pointer" } satisfies CSSProperties,
  nameLink: { color: "var(--text-primary)", fontWeight: 600, textDecoration: "none" } satisfies CSSProperties,
  mono: { fontFamily: "var(--font-mono)" } satisfies CSSProperties,
  status: (status: EvalRunStatus): CSSProperties => ({ fontWeight: 600, color: STATUS_COLOR[status] }),
} as const;
