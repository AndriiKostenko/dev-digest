import type { CSSProperties } from "react";

/** Co-located styles for DocPreview. */
export const s = {
  body: { fontSize: 14, color: "var(--text-primary)", overflowWrap: "anywhere" } satisfies CSSProperties,
  skeleton: { display: "flex", flexDirection: "column", gap: 10 } satisfies CSSProperties,
  note: { fontSize: 13, color: "var(--text-secondary)", lineHeight: 1.5 } satisfies CSSProperties,
} as const;
