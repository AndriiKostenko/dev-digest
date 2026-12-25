import type { CSSProperties } from "react";

export const s = {
  toolbar: { display: "flex", justifyContent: "flex-end", marginBottom: 8 } satisfies CSSProperties,
  scroll: { overflowX: "auto", border: "1px solid var(--border)", borderRadius: 8 } satisfies CSSProperties,
  table: { width: "100%", borderCollapse: "collapse", fontSize: 12.5 } satisfies CSSProperties,
  th: {
    textAlign: "left",
    padding: "8px 10px",
    fontSize: 11,
    fontWeight: 700,
    letterSpacing: "0.05em",
    textTransform: "uppercase",
    color: "var(--text-muted)",
    borderBottom: "1px solid var(--border)",
    whiteSpace: "nowrap",
  } satisfies CSSProperties,
  td: {
    padding: "8px 10px",
    borderBottom: "1px solid var(--border)",
    color: "var(--text-secondary)",
    whiteSpace: "nowrap",
  } satisfies CSSProperties,
  checkbox: { accentColor: "var(--accent)", cursor: "pointer" } satisfies CSSProperties,
  open: {
    background: "none",
    border: "none",
    padding: 0,
    color: "var(--accent)",
    cursor: "pointer",
    font: "inherit",
    textDecoration: "underline",
  } satisfies CSSProperties,
  running: { color: "var(--warn)", fontWeight: 600 } satisfies CSSProperties,
  empty: { fontSize: 13, color: "var(--text-muted)" } satisfies CSSProperties,
} as const;
