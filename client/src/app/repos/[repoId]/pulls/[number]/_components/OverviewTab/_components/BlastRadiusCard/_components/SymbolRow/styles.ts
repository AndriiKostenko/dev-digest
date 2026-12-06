import type { CSSProperties } from "react";

export const s = {
  row: { listStyle: "none" } satisfies CSSProperties,
  toggle: (expanded: boolean): CSSProperties => ({
    display: "flex",
    alignItems: "center",
    gap: 8,
    width: "100%",
    padding: "8px 10px",
    borderRadius: 6,
    background: expanded ? "var(--bg-hover)" : "none",
    border: "none",
    cursor: "pointer",
    textAlign: "left",
    color: "var(--text-primary)",
  }),
  muted: { color: "var(--text-muted)", flexShrink: 0 } satisfies CSSProperties,
  accent: { color: "var(--accent-text)", flexShrink: 0 } satisfies CSSProperties,
  symbol: { fontSize: 14, fontWeight: 600 } satisfies CSSProperties,
  count: { marginLeft: "auto", fontSize: 13, color: "var(--text-muted)" } satisfies CSSProperties,
  body: { display: "flex", flexDirection: "column", gap: 12, minWidth: 0, padding: "8px 0 12px 22px" } satisfies CSSProperties,
  // Tree guide: a vertical line on the left, a short tick into each caller row.
  callers: {
    margin: 0,
    padding: 0,
    display: "flex",
    flexDirection: "column",
    gap: 8,
    minWidth: 0,
    borderLeft: "1px solid var(--border-strong)",
  } satisfies CSSProperties,
  caller: { display: "flex", alignItems: "center", gap: 6, listStyle: "none", minWidth: 0 } satisfies CSSProperties,
  tick: { width: 8, borderTop: "1px solid var(--border-strong)", flexShrink: 0 } satisfies CSSProperties,
  // One line per caller: a long path is cut with an ellipsis (full path in the tooltip).
  location: {
    flex: "1 1 auto",
    minWidth: 0,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  } satisfies CSSProperties,
  plainLocation: { fontSize: 13, color: "var(--text-secondary)" } satisfies CSSProperties,
  chips: { display: "flex", flexDirection: "column", gap: 6, paddingLeft: 10 } satisfies CSSProperties,
  chipList: { display: "flex", flexWrap: "wrap", gap: 6, margin: 0, padding: 0, listStyle: "none" } satisfies CSSProperties,
} as const;
