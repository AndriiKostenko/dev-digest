import type { CSSProperties } from "react";

/** Co-located styles for SectionCard. */
export const s = {
  card: {
    background: "var(--bg-elevated)",
    border: "1px solid var(--border)",
    borderRadius: 9,
    scrollMarginTop: 72,
    minWidth: 0,
  } satisfies CSSProperties,
  heading: { margin: 0, fontSize: "inherit" } satisfies CSSProperties,
  toggle: {
    display: "flex",
    alignItems: "center",
    gap: 10,
    width: "100%",
    padding: "14px 18px",
    background: "transparent",
    border: "none",
    textAlign: "left",
    cursor: "pointer",
    color: "var(--text-primary)",
  } satisfies CSSProperties,
  icon: { color: "var(--accent-text)", flexShrink: 0 } satisfies CSSProperties,
  title: { fontSize: 15, fontWeight: 650 } satisfies CSSProperties,
  note: { fontSize: 12.5, color: "var(--text-muted)", margin: "0 0 10px" } satisfies CSSProperties,
  chevron: { marginLeft: "auto", color: "var(--text-muted)", flexShrink: 0 } satisfies CSSProperties,
  body: { padding: "0 18px 18px" } satisfies CSSProperties,
} as const;
