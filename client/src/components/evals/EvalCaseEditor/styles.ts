import type { CSSProperties } from "react";

const textArea = {
  width: "100%",
  resize: "vertical",
  padding: "10px 12px",
  borderRadius: 7,
  border: "1px solid var(--border-strong)",
  background: "var(--bg-surface)",
  color: "var(--text-primary)",
  fontSize: 13,
  lineHeight: 1.55,
  outline: "none",
  whiteSpace: "pre",
  overflowWrap: "normal",
  overflowX: "auto",
} satisfies CSSProperties;

/** Co-located styles for EvalCaseEditor. CSS variables only. */
export const s = {
  grid: { display: "grid", gridTemplateColumns: "minmax(0, 1fr) minmax(0, 1fr)", minHeight: 420 } satisfies CSSProperties,
  left: { padding: 24, borderRight: "1px solid var(--border)", display: "flex", flexDirection: "column" } satisfies CSSProperties,
  right: { padding: 24, display: "flex", flexDirection: "column", gap: 12 } satisfies CSSProperties,
  label: { fontSize: 13, fontWeight: 600, color: "var(--text-secondary)" } satisfies CSSProperties,
  required: { color: "var(--crit)", marginLeft: 4 } satisfies CSSProperties,
  field: { display: "flex", flexDirection: "column", gap: 8, marginBottom: 20 } satisfies CSSProperties,
  tabBody: { paddingTop: 12, display: "flex", flexDirection: "column", gap: 12 } satisfies CSSProperties,
  diff: { ...textArea, minHeight: 260 } satisfies CSSProperties,
  body: { ...textArea, whiteSpace: "pre-wrap", minHeight: 120 } satisfies CSSProperties,
  json: { ...textArea, minHeight: 300, flex: 1 } satisfies CSSProperties,
  expectedHeader: { display: "flex", alignItems: "center", gap: 10 } satisfies CSSProperties,
  skeleton: { marginLeft: "auto" } satisfies CSSProperties,
  hint: { fontSize: 12, color: "var(--text-muted)", lineHeight: 1.45 } satisfies CSSProperties,
  valid: { fontSize: 12, fontWeight: 600, color: "var(--ok)" } satisfies CSSProperties,
  invalid: { fontSize: 12, fontWeight: 600, color: "var(--crit)" } satisfies CSSProperties,
  warning: {
    padding: "10px 12px",
    borderRadius: 7,
    background: "var(--warn-bg)",
    color: "var(--warn)",
    fontSize: 13,
    lineHeight: 1.45,
  } satisfies CSSProperties,
  notice: {
    padding: "10px 12px",
    borderRadius: 7,
    background: "var(--bg-surface)",
    color: "var(--text-secondary)",
    fontSize: 13,
  } satisfies CSSProperties,
  footer: { display: "flex", gap: 10, justifyContent: "flex-end", alignItems: "center" } satisfies CSSProperties,
  confirm: { marginRight: "auto" } satisfies CSSProperties,
} as const;
