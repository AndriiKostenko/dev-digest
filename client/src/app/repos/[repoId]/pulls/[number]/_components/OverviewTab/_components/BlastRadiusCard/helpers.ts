import type { BlastResponse } from "@devdigest/shared";
import { githubBlobUrl } from "@/lib/github-urls";

export interface BlastStats {
  symbols: number;
  callers: number;
  endpoints: number;
  crons: number;
}

/** Stat row numbers: callers summed over groups, endpoints and crons unique across groups. */
export function blastStats(blast: BlastResponse): BlastStats {
  return {
    symbols: blast.changed_symbols.length,
    callers: blast.downstream.reduce((n, g) => n + g.callers.length, 0),
    endpoints: new Set(blast.downstream.flatMap((g) => g.endpoints_affected)).size,
    crons: new Set(blast.downstream.flatMap((g) => g.crons_affected)).size,
  };
}

/** GitHub link to a caller line at the PR head, or null when the repo name is unknown. */
export function callerHref(
  repoFullName: string | null,
  headSha: string,
  file: string,
  line: number,
): string | null {
  return repoFullName ? githubBlobUrl(repoFullName, headSha, file, line) : null;
}
