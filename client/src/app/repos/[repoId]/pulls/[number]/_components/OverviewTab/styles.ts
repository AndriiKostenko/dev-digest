import type { CSSProperties } from "react";

export const s = {
  /* Intent | Blast radius side by side on wide screens, stacked below ~1000px. */
  briefGrid: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fit, minmax(460px, 1fr))",
    gap: 20,
    alignItems: "start",
  } satisfies CSSProperties,
  gridCell: { minWidth: 0 } satisfies CSSProperties,
  descriptionBox: {
    border: "1px solid var(--border)",
    borderRadius: 8,
    background: "var(--bg-elevated)",
    padding: 18,
    fontSize: 14,
    color: "var(--text-secondary)",
    whiteSpace: "pre-wrap",
    lineHeight: 1.55,
  } satisfies CSSProperties,
} as const;
