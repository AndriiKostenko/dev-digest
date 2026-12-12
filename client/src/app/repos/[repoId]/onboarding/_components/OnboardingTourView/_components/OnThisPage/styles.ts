import type { CSSProperties } from "react";

const link = {
  display: "block",
  padding: "6px 10px",
  // Longhands only: linkActive overrides the colour, and React warns when a shorthand
  // (borderLeft) and its longhand (borderLeftColor) are mixed across re-renders.
  borderLeftWidth: 2,
  borderLeftStyle: "solid",
  borderLeftColor: "var(--border)",
  fontSize: 13,
  color: "var(--text-secondary)",
  textDecoration: "none",
} satisfies CSSProperties;

/** Co-located styles for OnThisPage. */
export const s = {
  nav: { position: "sticky", top: 16 } satisfies CSSProperties,
  heading: {
    fontSize: 11.5,
    fontWeight: 600,
    textTransform: "uppercase",
    letterSpacing: "0.06em",
    color: "var(--text-muted)",
    marginBottom: 8,
  } satisfies CSSProperties,
  list: { listStyle: "none", margin: 0, padding: 0 } satisfies CSSProperties,
  link,
  linkActive: {
    ...link,
    borderLeftColor: "var(--accent)",
    color: "var(--accent-text)",
    fontWeight: 600,
  } satisfies CSSProperties,
} as const;
