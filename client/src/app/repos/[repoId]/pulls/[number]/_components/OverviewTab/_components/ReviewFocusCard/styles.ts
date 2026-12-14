import type { CSSProperties } from "react";

export const s = {
  card: { display: "flex", flexDirection: "column", gap: 12 } satisfies CSSProperties,
  header: { display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" } satisfies CSSProperties,
  title: {
    display: "inline-flex",
    alignItems: "center",
    gap: 8,
    margin: 0,
    fontSize: 14,
    fontWeight: 700,
    color: "var(--text-primary)",
  } satisfies CSSProperties,
  titleIcon: { color: "var(--accent)" } satisfies CSSProperties,
  list: { margin: 0, paddingLeft: 20, display: "flex", flexDirection: "column", gap: 8 } satisfies CSSProperties,
  row: { fontSize: 13, lineHeight: 1.5, color: "var(--text-secondary)" } satisfies CSSProperties,
  empty: { fontSize: 13, color: "var(--text-muted)" } satisfies CSSProperties,
} as const;
