import type { CSSProperties } from "react";

export const s = {
  button: {
    fontFamily: "var(--font-mono)",
    fontSize: 12.5,
    wordBreak: "break-all",
    padding: 0,
    border: "none",
    background: "transparent",
    color: "var(--accent-text)",
    cursor: "pointer",
    textAlign: "left",
    textDecoration: "underline",
    textUnderlineOffset: 2,
  } satisfies CSSProperties,
  link: {
    fontFamily: "var(--font-mono)",
    fontSize: 12.5,
    wordBreak: "break-all",
    color: "var(--accent-text)",
    textDecoration: "underline",
    textUnderlineOffset: 2,
  } satisfies CSSProperties,
  text: {
    fontFamily: "var(--font-mono)",
    fontSize: 12.5,
    wordBreak: "break-all",
    color: "var(--text-secondary)",
  } satisfies CSSProperties,
} as const;
