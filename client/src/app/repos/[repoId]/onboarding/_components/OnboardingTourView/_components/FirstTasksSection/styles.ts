import type { CSSProperties } from "react";

/** Co-located styles for FirstTasksSection. */
export const s = {
  needsTour: { display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" } satisfies CSSProperties,
  list: { listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 10 } satisfies CSSProperties,
  task: {
    padding: "10px 12px",
    border: "1px solid var(--border)",
    borderRadius: 7,
  } satisfies CSSProperties,
  title: { fontSize: 13.5, fontWeight: 600, color: "var(--text-primary)" } satisfies CSSProperties,
  description: { fontSize: 13, color: "var(--text-secondary)", marginTop: 2 } satisfies CSSProperties,
  paths: { display: "flex", flexWrap: "wrap", alignItems: "center", gap: 6, marginTop: 8 } satisfies CSSProperties,
  touches: { fontSize: 12, color: "var(--text-muted)" } satisfies CSSProperties,
  chip: {
    fontSize: 12,
    padding: "1px 6px",
    borderRadius: 4,
    background: "var(--bg-hover)",
    color: "var(--accent-text)",
    wordBreak: "break-all",
  } satisfies CSSProperties,
  muted: { margin: 0, fontSize: 13, color: "var(--text-muted)" } satisfies CSSProperties,
} as const;
