import type { CSSProperties } from "react";

const banner = {
  marginBottom: 16,
  padding: "10px 12px",
  borderRadius: 7,
  fontSize: 13,
  lineHeight: 1.5,
} satisfies CSSProperties;

/** Co-located styles for StatusBanner. */
export const s = {
  error: { ...banner, background: "var(--crit-bg)", color: "var(--crit)" } satisfies CSSProperties,
  warn: { ...banner, background: "var(--warn-bg)", color: "var(--warn)" } satisfies CSSProperties,
  info: {
    ...banner,
    background: "var(--bg-elevated)",
    border: "1px solid var(--border)",
    color: "var(--text-secondary)",
  } satisfies CSSProperties,
  stale: {
    ...banner,
    display: "flex",
    alignItems: "center",
    gap: 12,
    background: "var(--warn-bg)",
    color: "var(--warn)",
  } satisfies CSSProperties,
  staleText: { flex: 1 } satisfies CSSProperties,
  title: { fontWeight: 600, marginBottom: 2 } satisfies CSSProperties,
  reasons: { margin: "4px 0 0", paddingLeft: 18 } satisfies CSSProperties,
  dropped: { margin: "0 0 16px", fontSize: 12.5, color: "var(--text-muted)" } satisfies CSSProperties,
} as const;
