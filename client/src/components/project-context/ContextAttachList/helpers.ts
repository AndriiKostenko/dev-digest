import type { SpecFile } from "@devdigest/shared";

/** One row of a Context tab: a repo document, an attached path, or both. */
export interface AttachRowData {
  path: string;
  /** The listed document; null when the attached path is not in the active repo. */
  doc: SpecFile | null;
  attached: boolean;
  /** 1-based attachment position when attached. */
  position: number | null;
}

/** Move the item at `from` to index `to`. Returns a new array; out-of-range indexes return a copy. */
function reorder<T>(list: readonly T[], from: number, to: number): T[] {
  const out = list.slice();
  if (from < 0 || from >= out.length || to < 0 || to >= out.length || from === to) return out;
  const [item] = out.splice(from, 1);
  out.splice(to, 0, item as T);
  return out;
}

/** Attached paths first, in attachment order (a path missing from the repo keeps its place with
 *  `doc: null`); then the other listed documents in list order. */
export function buildRows(docs: readonly SpecFile[], paths: readonly string[]): AttachRowData[] {
  const byPath = new Map(docs.map((d) => [d.path, d]));
  const attached = new Set(paths);
  const attachedRows = paths.map((path, i) => ({
    path,
    doc: byPath.get(path) ?? null,
    attached: true,
    position: i + 1,
  }));
  const rest = docs
    .filter((d) => !attached.has(d.path))
    .map((d) => ({ path: d.path, doc: d, attached: false, position: null }));
  return [...attachedRows, ...rest];
}

/** Rows whose path contains `query`, case-insensitive. A blank query keeps every row. */
export function filterRows(rows: readonly AttachRowData[], query: string): AttachRowData[] {
  const q = query.trim().toLowerCase();
  if (!q) return rows.slice();
  return rows.filter((r) => r.path.toLowerCase().includes(q));
}

/** Attach `path` at the end, or detach it. */
export function toggle(paths: readonly string[], path: string): string[] {
  return paths.includes(path) ? paths.filter((p) => p !== path) : [...paths, path];
}

/** Move `path` to where `target` is now. Unknown paths leave the order unchanged. */
export function moveTo(paths: readonly string[], path: string, target: string): string[] {
  return reorder(paths, paths.indexOf(path), paths.indexOf(target));
}

/** Move `path` one step up (-1) or down (+1); clamped at the ends. */
export function moveBy(paths: readonly string[], path: string, delta: -1 | 1): string[] {
  const from = paths.indexOf(path);
  return from < 0 ? paths.slice() : reorder(paths, from, from + delta);
}

/** Sum of the token counts of the attached paths found in the repo list (too-large → 0). */
export function attachedTokens(docs: readonly SpecFile[], paths: readonly string[]): number {
  const byPath = new Map(docs.map((d) => [d.path, d]));
  return paths.reduce((sum, p) => sum + (byPath.get(p)?.tokens ?? 0), 0);
}

/** Split a repo path into its file name and folder (`""` for a file at the repo root). */
export function splitPath(path: string): { name: string; folder: string } {
  const i = path.lastIndexOf("/");
  return i < 0 ? { name: path, folder: "" } : { name: path.slice(i + 1), folder: path.slice(0, i) };
}

/** Size in KB, rounded up, for the too-large note. Null when the size is unknown. */
export function sizeKb(bytes: number | null | undefined): number | null {
  return bytes == null ? null : Math.ceil(bytes / 1024);
}
