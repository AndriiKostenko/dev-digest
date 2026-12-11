import type { CSSProperties } from "react";

/** Co-located styles for DocumentList. */
export const s = {
  list: { listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 4 } satisfies CSSProperties,
  row: {
    width: "100%",
    display: "flex",
    flexDirection: "column",
    alignItems: "flex-start",
    gap: 6,
    padding: "9px 11px",
    borderRadius: 7,
    border: "1px solid transparent",
    background: "transparent",
    color: "var(--text-primary)",
    textAlign: "left",
    cursor: "pointer",
  } satisfies CSSProperties,
  rowSelected: { background: "var(--accent-bg)", borderColor: "var(--accent)" } satisfies CSSProperties,
  path: { fontSize: 12.5, wordBreak: "break-all" } satisfies CSSProperties,
  meta: { display: "flex", alignItems: "center", gap: 8 } satisfies CSSProperties,
  tokens: { fontSize: 12, color: "var(--text-muted)" } satisfies CSSProperties,
} as const;
