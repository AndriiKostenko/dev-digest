/* Pure helpers for ArchitectureSection. */

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Wraps every known repo path that appears in the prose as plain text in backticks, so the
 * Markdown renderer shows it as an inline code chip (AC-47). Text already inside a code span is
 * left alone. A path matches only as a whole token: after start/space/bracket/quote, and before
 * end/space/closing punctuation or a sentence-ending dot.
 */
export function chipPaths(prose: string, paths: readonly string[]): string {
  const usable = [...new Set(paths)].filter((p) => p.length > 1).sort((a, b) => b.length - a.length);
  if (usable.length === 0) return prose;
  const re = new RegExp(
    `(^|[\\s(\\["'])(${usable.map(escapeRegExp).join("|")})(?=$|[\\s)\\]"',;:!?]|\\.(?:\\s|$))`,
    "g",
  );
  // Split on backticks: odd segments are inside code spans.
  return prose
    .split("`")
    .map((seg, i) => (i % 2 === 1 ? seg : seg.replace(re, (_m, pre: string, path: string) => `${pre}\`${path}\``)))
    .join("`");
}
