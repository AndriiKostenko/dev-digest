import type { CSSProperties } from "react";

export const s = {
  list: { display: "flex", flexDirection: "column", gap: 8, listStyle: "none", margin: 0, padding: 0 } satisfies CSSProperties,
  row: {
    display: "flex",
    alignItems: "center",
    gap: 12,
    padding: "12px 16px",
    background: "var(--bg-elevated)",
    border: "1px solid var(--border)",
    borderRadius: 8,
  } satisfies CSSProperties,
  main: { flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 4 } satisfies CSSProperties,
  name: { fontSize: 14, fontWeight: 600, color: "var(--text-primary)" } satisfies CSSProperties,
  outcome: (tone: "ok" | "crit" | "muted"): CSSProperties => ({
    fontSize: 12.5,
    color: tone === "ok" ? "var(--ok)" : tone === "crit" ? "var(--crit)" : "var(--text-muted)",
  }),
  summary: {
    fontSize: 12,
    color: "var(--text-secondary)",
    padding: "2px 8px",
    borderRadius: 4,
    background: "var(--bg-surface)",
    whiteSpace: "nowrap",
  } satisfies CSSProperties,
  actions: { display: "flex", gap: 4 } satisfies CSSProperties,
  empty: { fontSize: 13, color: "var(--text-muted)" } satisfies CSSProperties,
  dialogBody: { padding: "18px 24px", fontSize: 14, color: "var(--text-secondary)" } satisfies CSSProperties,
  dialogFooter: { display: "flex", justifyContent: "flex-end", gap: 8 } satisfies CSSProperties,
} as const;
