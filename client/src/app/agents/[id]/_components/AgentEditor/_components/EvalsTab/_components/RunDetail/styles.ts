import type { CSSProperties } from "react";

export const s = {
  body: { padding: "16px 24px", display: "flex", flexDirection: "column", gap: 12 } satisfies CSSProperties,
  muted: { fontSize: 13, color: "var(--text-muted)" } satisfies CSSProperties,
  error: { fontSize: 13, color: "var(--crit)" } satisfies CSSProperties,
  caseCard: {
    border: "1px solid var(--border)",
    borderRadius: 8,
    padding: "12px 14px",
    background: "var(--bg-surface)",
  } satisfies CSSProperties,
  caseHeader: { display: "flex", alignItems: "center", gap: 10, marginBottom: 8 } satisfies CSSProperties,
  caseName: { fontSize: 14, fontWeight: 600, color: "var(--text-primary)" } satisfies CSSProperties,
  verdict: (tone: "ok" | "crit"): CSSProperties => ({
    fontSize: 12,
    fontWeight: 600,
    color: tone === "ok" ? "var(--ok)" : "var(--crit)",
  }),
  sectionLabel: {
    fontSize: 11,
    fontWeight: 700,
    letterSpacing: "0.05em",
    textTransform: "uppercase",
    color: "var(--text-muted)",
    margin: "8px 0 4px",
  } satisfies CSSProperties,
  list: { margin: 0, paddingLeft: 18, fontSize: 12.5, color: "var(--text-secondary)" } satisfies CSSProperties,
} as const;
