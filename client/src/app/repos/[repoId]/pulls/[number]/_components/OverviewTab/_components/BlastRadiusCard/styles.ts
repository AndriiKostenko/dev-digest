import type { CSSProperties } from "react";

export const s = {
  card: { display: "flex", flexDirection: "column", gap: 14 } satisfies CSSProperties,
  degraded: {
    display: "flex",
    gap: 10,
    padding: "10px 12px",
    borderRadius: 6,
    background: "var(--warn-bg)",
    color: "var(--text-secondary)",
    fontSize: 13,
    lineHeight: 1.5,
  } satisfies CSSProperties,
  degradedIcon: { color: "var(--warn)", flexShrink: 0, marginTop: 2 } satisfies CSSProperties,
  degradedTitle: { fontWeight: 600, color: "var(--text-primary)" } satisfies CSSProperties,
  empty: { margin: 0, fontSize: 13, color: "var(--text-muted)" } satisfies CSSProperties,
  stats: {
    display: "flex",
    flexWrap: "wrap",
    alignItems: "center",
    columnGap: 22,
    rowGap: 8,
    margin: 0,
    padding: 0,
    listStyle: "none",
  } satisfies CSSProperties,
  stat: {
    display: "inline-flex",
    alignItems: "center",
    gap: 6,
    fontSize: 14,
    color: "var(--text-secondary)",
  } satisfies CSSProperties,
  statIcon: { color: "var(--text-muted)" } satisfies CSSProperties,
  statValue: { fontWeight: 700, color: "var(--text-primary)" } satisfies CSSProperties,
  tree: { display: "flex", flexDirection: "column", gap: 4, margin: 0, padding: 0 } satisfies CSSProperties,
  skeleton: { display: "flex", flexDirection: "column", gap: 12 } satisfies CSSProperties,
} as const;
