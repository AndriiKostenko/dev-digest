import type { CSSProperties } from "react";

/** Co-located styles for OnboardingTourView. */
export const s = {
  page: { padding: "24px 32px 44px", maxWidth: 1200, margin: "0 auto" } satisfies CSSProperties,
  skeletons: { display: "flex", flexDirection: "column", gap: 12 } satisfies CSSProperties,
  columns: {
    display: "grid",
    gridTemplateColumns: "200px minmax(0, 1fr)",
    gap: 28,
    alignItems: "start",
  } satisfies CSSProperties,
  cards: { display: "flex", flexDirection: "column", gap: 16, minWidth: 0 } satisfies CSSProperties,
} as const;
