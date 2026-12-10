import type { BlastDegradedReason, BlastRadius, DownstreamImpact } from '@devdigest/shared';

/**
 * What the repo-intel facade's `getBlastRadius` returns, declared here as a
 * structural type so the domain never imports `repo-intel` (its index.ts
 * re-exports the service and routes).
 */
export interface BlastFacadeResult {
  changedSymbols: { file: string; name: string; kind: string }[];
  /** Flat, rank-desc caller list; `viaSymbol` names the changed symbol it reaches. */
  callers: { file: string; symbol: string; viaSymbol: string; line: number; rank: number }[];
  /** Flat union of endpoints; cannot be attributed to a symbol. */
  impactedEndpoints: string[];
  /** Per caller file facts; present only on the persistent (non-degraded) path. */
  factsByFile?: Record<string, { endpoints: string[]; crons: string[] }>;
  degraded?: boolean;
  reason?: BlastDegradedReason;
}

export interface BlastCounts {
  symbols: number;
  callers: number;
  endpoints: number;
  crons: number;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Plain-text summary, e.g. `2 symbols · 14 callers · 3 endpoints · 1 cron`. */
export function blastSummary(c: BlastCounts): string {
  return [
    plural(c.symbols, 'symbol', 'symbols'),
    plural(c.callers, 'caller', 'callers'),
    plural(c.endpoints, 'endpoint', 'endpoints'),
    plural(c.crons, 'cron', 'crons'),
  ].join(' · ');
}

const sortedUnique = (values: Iterable<string>) => [...new Set(values)].sort();

/**
 * Maps the facade result to the `BlastRadius` contract (D3, D4). Pure: no
 * analysis, no limits beyond what the facade already applied.
 * `indexStatus` is the repo's index status (`full`, `partial`, …) or null when
 * it was not read (the result was already degraded).
 */
export function buildBlastRadius(result: BlastFacadeResult, indexStatus: string | null): BlastRadius {
  const changed_symbols = result.changedSymbols.map((s) => ({ name: s.name, file: s.file, kind: s.kind }));

  // Group callers by viaSymbol, keeping facade order inside each group.
  const groups = new Map<string, BlastFacadeResult['callers']>();
  for (const c of result.callers) {
    const group = groups.get(c.viaSymbol) ?? [];
    group.push(c);
    groups.set(c.viaSymbol, group);
  }

  // Order: first changed_symbols index of the name; names not in changed_symbols last, first-seen order.
  const firstIndex = new Map<string, number>();
  changed_symbols.forEach((s, i) => {
    if (!firstIndex.has(s.name)) firstIndex.set(s.name, i);
  });
  const names = [...groups.keys()];
  const ordered = names
    .map((name, seen) => ({ name, seen, idx: firstIndex.get(name) ?? Number.POSITIVE_INFINITY }))
    .sort((a, b) => a.idx - b.idx || a.seen - b.seen)
    .map((g) => g.name);

  const facts = result.factsByFile;
  const downstream: DownstreamImpact[] = ordered.map((name) => {
    const callers = groups.get(name) ?? [];
    const files = new Set(callers.map((c) => c.file));
    const endpoints: string[] = [];
    const crons: string[] = [];
    if (facts) {
      for (const f of files) {
        endpoints.push(...(facts[f]?.endpoints ?? []));
        crons.push(...(facts[f]?.crons ?? []));
      }
    }
    return {
      symbol: name,
      callers: callers.map((c) => ({ name: c.symbol, file: c.file, line: c.line })),
      endpoints_affected: sortedUnique(endpoints),
      crons_affected: sortedUnique(crons),
    };
  });

  let degraded = result.degraded ?? false;
  let degraded_reason: BlastDegradedReason | null = result.reason ?? null;
  if (!degraded && indexStatus === 'partial') {
    degraded = true;
    degraded_reason = 'index_partial';
  }

  const summary = blastSummary({
    symbols: changed_symbols.length,
    callers: downstream.reduce((n, g) => n + g.callers.length, 0),
    endpoints: new Set(downstream.flatMap((g) => g.endpoints_affected)).size,
    crons: new Set(downstream.flatMap((g) => g.crons_affected)).size,
  });

  return { changed_symbols, downstream, summary, degraded, degraded_reason };
}
