import type { CSSProperties } from "react";

/** Co-located styles for CriticalPathsSection. */
export const s = {
  list: { listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column" } satisfies CSSProperties,
  row: {
    display: "flex",
    alignItems: "flex-start",
    gap: 10,
    padding: "10px 0",
    borderTop: "1px solid var(--border)",
  } satisfies CSSProperties,
  icon: { color: "var(--text-muted)", marginTop: 2, flexShrink: 0 } satisfies CSSProperties,
  text: { flex: 1, minWidth: 0 } satisfies CSSProperties,
  path: { fontSize: 13, wordBreak: "break-all", color: "var(--text-primary)" } satisfies CSSProperties,
  reason: { fontSize: 12.5, color: "var(--text-secondary)", marginTop: 2 } satisfies CSSProperties,
  open: {
    display: "inline-flex",
    alignItems: "center",
    gap: 6,
    padding: "4px 9px",
    border: "1px solid var(--border)",
    borderRadius: 6,
    fontSize: 12.5,
    color: "var(--text-secondary)",
    textDecoration: "none",
    flexShrink: 0,
  } satisfies CSSProperties,
  muted: { margin: 0, fontSize: 13, color: "var(--text-muted)" } satisfies CSSProperties,
} as const;
