import type { SpecFile } from "@devdigest/shared";

export type Selection = { kind: "doc"; file: SpecFile } | { kind: "missing"; path: string };

/**
 * What the preview shows: the document named by `?path=` when it is listed, a "missing" state
 * for a `?path=` that is not listed (e.g. a "Specs read" link to a deleted document), and the
 * first document when there is no `?path=`. Null when the list is empty (the empty state shows).
 * The query parameter is only matched against the listed paths, never fetched as given.
 */
export function pickSelected(files: SpecFile[], requested: string | null | undefined): Selection | null {
  if (files.length === 0) return null;
  if (requested) {
    const match = files.find((f) => f.path === requested);
    return match ? { kind: "doc", file: match } : { kind: "missing", path: requested };
  }
  return { kind: "doc", file: files[0]! };
}

/** The searched globs as one readable string for the empty state. */
export function globsLabel(globs: string[]): string {
  return globs.join(", ");
}

/** `?path=` search string for a selected document. */
export function pathSearch(path: string): string {
  return `?path=${encodeURIComponent(path)}`;
}
