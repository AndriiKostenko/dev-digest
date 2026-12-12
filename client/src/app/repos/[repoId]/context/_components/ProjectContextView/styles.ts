import type { CSSProperties } from "react";

/** Co-located styles for ProjectContextView. */
export const s = {
  page: { padding: "24px 32px 44px", maxWidth: 1200, margin: "0 auto" } satisfies CSSProperties,
  header: { display: "flex", alignItems: "flex-start", gap: 14, marginBottom: 20 } satisfies CSSProperties,
  headerText: { flex: 1, minWidth: 0 } satisfies CSSProperties,
  h1: { fontSize: 24, fontWeight: 700, letterSpacing: "-0.02em" } satisfies CSSProperties,
  subtitle: { fontSize: 14, color: "var(--text-secondary)", marginTop: 4 } satisfies CSSProperties,
  banner: {
    marginBottom: 16,
    padding: "10px 12px",
    borderRadius: 7,
    background: "var(--warn-bg)",
    color: "var(--warn)",
    fontSize: 13,
    lineHeight: 1.5,
  } satisfies CSSProperties,
  error: {
    marginBottom: 16,
    padding: "10px 12px",
    borderRadius: 7,
    background: "var(--crit-bg)",
    color: "var(--crit)",
    fontSize: 13,
    lineHeight: 1.5,
  } satisfies CSSProperties,
  errorTitle: { fontWeight: 600, marginBottom: 2 } satisfies CSSProperties,
  columns: { display: "grid", gridTemplateColumns: "minmax(260px, 360px) 1fr", gap: 20, alignItems: "start" } satisfies CSSProperties,
  skeletons: { display: "flex", flexDirection: "column", gap: 8 } satisfies CSSProperties,
  preview: {
    border: "1px solid var(--border)",
    borderRadius: 9,
    padding: "16px 20px",
    minWidth: 0,
  } satisfies CSSProperties,
  previewHeader: {
    display: "flex",
    alignItems: "center",
    gap: 10,
    paddingBottom: 12,
    marginBottom: 14,
    borderBottom: "1px solid var(--border)",
  } satisfies CSSProperties,
  previewPath: { flex: 1, minWidth: 0, fontSize: 13, wordBreak: "break-all" } satisfies CSSProperties,
  usedBy: { fontSize: 12.5, color: "var(--text-muted)", whiteSpace: "nowrap" } satisfies CSSProperties,
} as const;
