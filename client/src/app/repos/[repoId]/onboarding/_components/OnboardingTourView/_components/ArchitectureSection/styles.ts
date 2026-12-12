import type { CSSProperties } from "react";

/** Co-located styles for ArchitectureSection. */
export const s = {
  root: { display: "flex", flexDirection: "column", gap: 16 } satisfies CSSProperties,
  subheading: {
    fontSize: 12,
    fontWeight: 600,
    textTransform: "uppercase",
    letterSpacing: "0.05em",
    color: "var(--text-muted)",
    margin: "0 0 8px",
  } satisfies CSSProperties,
  stack: {
    display: "grid",
    gridTemplateColumns: "max-content 1fr",
    columnGap: 16,
    rowGap: 4,
    margin: 0,
    fontSize: 13,
  } satisfies CSSProperties,
  term: { color: "var(--text-secondary)" } satisfies CSSProperties,
  value: { margin: 0, color: "var(--text-primary)" } satisfies CSSProperties,
  folders: { listStyle: "none", margin: 0, padding: 0, display: "flex", flexWrap: "wrap", gap: 8 } satisfies CSSProperties,
  folder: {
    display: "inline-flex",
    alignItems: "center",
    gap: 8,
    padding: "4px 10px",
    border: "1px solid var(--border)",
    borderRadius: 6,
    fontSize: 12.5,
    maxWidth: "100%",
  } satisfies CSSProperties,
  folderPath: { wordBreak: "break-all" } satisfies CSSProperties,
  folderCount: { color: "var(--text-muted)", whiteSpace: "nowrap" } satisfies CSSProperties,
  muted: { margin: 0, fontSize: 13, color: "var(--text-muted)" } satisfies CSSProperties,
  prose: { fontSize: 13.5, lineHeight: 1.6, color: "var(--text-primary)", overflowWrap: "anywhere" } satisfies CSSProperties,
  chip: {
    fontSize: "0.92em",
    padding: "1px 6px",
    borderRadius: 4,
    background: "var(--bg-hover)",
    color: "var(--accent-text)",
    wordBreak: "break-all",
  } satisfies CSSProperties,
  diagram: { margin: 0 } satisfies CSSProperties,
} as const;
