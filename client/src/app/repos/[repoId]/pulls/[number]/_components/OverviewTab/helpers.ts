/** Length of an abbreviated commit SHA in the stale badges of the Overview cards. */
export const SHORT_SHA_LENGTH = 7;

/** Abbreviated commit SHA; empty string when unknown (intents stored before M3 have no head SHA). */
export function shortSha(sha: string | null | undefined): string {
  return sha ? sha.slice(0, SHORT_SHA_LENGTH) : "";
}

/** Query params that `diffFileHref` sets itself. */
const DIFF_FILE_PARAMS = new Set(["tab", "file"]);

/**
 * Query string (with `?`) that opens `path` on the Files changed tab (AC-20): keeps the other params of
 * `search` and sets `tab=diff&file=<path>`. The path is encoded with `encodeURIComponent`, so a space
 * becomes `%20` and `/` becomes `%2F`.
 */
export function diffFileHref(search: string, path: string): string {
  const kept = search
    .replace(/^\?/, "")
    .split("&")
    .filter((pair) => pair !== "" && !DIFF_FILE_PARAMS.has(decodeURIComponent(pair.split("=")[0] ?? "")));
  return `?${[...kept, "tab=diff", `file=${encodeURIComponent(path)}`].join("&")}`;
}
