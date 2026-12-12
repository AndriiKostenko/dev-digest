import type { CSSProperties } from "react";

/** Co-located styles for ReadingPathSection. */
export const s = {
  list: { listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 10 } satisfies CSSProperties,
  step: { display: "flex", alignItems: "flex-start", gap: 12 } satisfies CSSProperties,
  badge: {
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    minWidth: 24,
    height: 24,
    padding: "0 6px",
    borderRadius: 6,
    border: "1px solid var(--accent)",
    background: "var(--accent-bg)",
    color: "var(--accent-text)",
    fontSize: 12,
    fontWeight: 600,
    flexShrink: 0,
  } satisfies CSSProperties,
  text: { flex: 1, minWidth: 0 } satisfies CSSProperties,
  path: { fontSize: 13, wordBreak: "break-all", color: "var(--text-primary)" } satisfies CSSProperties,
  reason: { fontSize: 12.5, color: "var(--text-secondary)", marginTop: 2 } satisfies CSSProperties,
  empty: { display: "flex", flexDirection: "column", gap: 4 } satisfies CSSProperties,
  emptyTitle: { margin: 0, fontSize: 13.5, fontWeight: 600, color: "var(--text-primary)" } satisfies CSSProperties,
  muted: { margin: 0, fontSize: 13, color: "var(--text-muted)" } satisfies CSSProperties,
} as const;
