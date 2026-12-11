import type { CSSProperties } from "react";

/** Co-located styles for AttachRow. */
export const s = {
  row: ({ attached, dragging, over }: { attached: boolean; dragging: boolean; over: boolean }): CSSProperties => ({
    padding: "8px 12px",
    borderRadius: 7,
    border: "1px solid " + (over ? "var(--accent)" : "var(--border)"),
    background: attached ? "var(--bg-elevated)" : "var(--bg-surface)",
    opacity: dragging ? 0.4 : 1,
    marginBottom: 6,
  }),
  line: { display: "flex", alignItems: "center", gap: 10, minWidth: 0 } satisfies CSSProperties,
  handle: {
    display: "inline-flex",
    padding: 2,
    border: "none",
    background: "transparent",
    color: "var(--text-muted)",
    cursor: "grab",
    borderRadius: 4,
  } satisfies CSSProperties,
  handleSpacer: { width: 18, flexShrink: 0 } satisfies CSSProperties,
  fieldset: { border: "none", margin: 0, padding: 0, minWidth: 0 } satisfies CSSProperties,
  path: { fontSize: 13, fontWeight: 600, color: "var(--text-primary)", overflowWrap: "anywhere" } satisfies CSSProperties,
  missingPath: {
    fontSize: 13,
    fontWeight: 600,
    color: "var(--text-muted)",
    textDecoration: "line-through",
    overflowWrap: "anywhere",
  } satisfies CSSProperties,
  folder: {
    fontSize: 12,
    color: "var(--text-muted)",
    minWidth: 0,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  } satisfies CSSProperties,
  muted: { fontSize: 12, color: "var(--text-muted)", whiteSpace: "nowrap" } satisfies CSSProperties,
  spacer: { flex: 1 } satisfies CSSProperties,
} as const;
