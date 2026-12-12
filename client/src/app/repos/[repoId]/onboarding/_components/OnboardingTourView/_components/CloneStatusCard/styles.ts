import type { CSSProperties } from "react";

/** Co-located styles for CloneStatusCard. */
export const s = {
  card: {
    display: "flex",
    alignItems: "center",
    gap: 14,
    padding: "18px 20px",
    background: "var(--bg-elevated)",
    border: "1px solid var(--border)",
    borderRadius: 9,
  } satisfies CSSProperties,
  iconBusy: { color: "var(--accent-text)", flexShrink: 0 } satisfies CSSProperties,
  iconWarn: { color: "var(--warn)", flexShrink: 0 } satisfies CSSProperties,
  text: { flex: 1, minWidth: 0 } satisfies CSSProperties,
  title: { fontSize: 15, fontWeight: 650 } satisfies CSSProperties,
  body: { fontSize: 13, color: "var(--text-secondary)", marginTop: 2 } satisfies CSSProperties,
} as const;
