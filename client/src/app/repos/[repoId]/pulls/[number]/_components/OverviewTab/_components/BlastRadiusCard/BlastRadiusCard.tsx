/* BlastRadiusCard — what else the PR's changes can affect (M4): a stat row, then one
   collapsible row per changed symbol with its callers and the endpoints/crons behind them.
   Read from the repo index; an incomplete index shows a marker next to whatever came back. */
"use client";

import React, { useState } from "react";
import { useTranslations } from "next-intl";
import { Card, ErrorState, Icon, Skeleton } from "@devdigest/ui";
import type { IconName } from "@devdigest/ui";
import { useBlastRadius } from "@/lib/hooks/blast";
import { SymbolRow } from "./_components/SymbolRow";
import { blastStats, type BlastStats } from "./helpers";
import { s } from "./styles";

interface BlastRadiusCardProps {
  prId: string;
  repoFullName: string | null;
  headSha: string;
}

const STATS: { key: keyof BlastStats; icon: IconName }[] = [
  { key: "symbols", icon: "Code" },
  { key: "callers", icon: "CornerDownRight" },
  { key: "endpoints", icon: "Globe" },
  { key: "crons", icon: "Clock" },
];

export function BlastRadiusCard({ prId, repoFullName, headSha }: BlastRadiusCardProps) {
  const t = useTranslations("blast");
  const query = useBlastRadius(prId);
  // Seeded with the first symbol once data arrives; `null` = not touched yet.
  const [expanded, setExpanded] = useState<Set<string> | null>(null);

  if (query.isPending) {
    return (
      <Card>
        <div role="status" aria-busy="true" style={s.skeleton}>
          <Skeleton height={18} width={220} />
          <Skeleton height={28} />
          <Skeleton height={80} />
        </div>
      </Card>
    );
  }

  // A failed refetch keeps the last good data (TanStack Query 5): show the error only when there is nothing to show.
  if (!query.data) {
    return (
      <Card>
        <ErrorState title={t("loadError")} onRetry={() => query.refetch()} />
      </Card>
    );
  }

  const blast = query.data;
  const stats = blastStats(blast);
  const open = expanded ?? new Set(blast.downstream.slice(0, 1).map((d) => d.symbol));
  const toggle = (symbol: string) => {
    const next = new Set(open);
    if (next.has(symbol)) next.delete(symbol);
    else next.add(symbol);
    setExpanded(next);
  };

  return (
    <Card>
      <div style={s.card}>

        {blast.degraded && (
          <div role="note" style={s.degraded}>
            <Icon.AlertTriangle size={15} style={s.degradedIcon} />
            <div>
              <div style={s.degradedTitle}>{t("degraded.title")}</div>
              {blast.degraded_reason && <div>{t(`degraded.reason.${blast.degraded_reason}`)}</div>}
            </div>
          </div>
        )}

        <ul aria-label={t("summaryLabel")} style={s.stats}>
          {STATS.map(({ key, icon }) => {
            const I = Icon[icon];
            return (
              <li key={key} style={s.stat}>
                <I size={14} style={s.statIcon} />
                <strong style={s.statValue}>{stats[key]}</strong>
                {t(`stat.${key}`, { count: stats[key] })}
              </li>
            );
          })}
        </ul>

        {blast.downstream.length === 0 ? (
          <p style={s.empty}>{t("noDownstream", { count: blast.changed_symbols.length })}</p>
        ) : (
          <ul style={s.tree}>
            {blast.downstream.map((impact) => (
              <SymbolRow
                key={impact.symbol}
                impact={impact}
                expanded={open.has(impact.symbol)}
                onToggle={() => toggle(impact.symbol)}
                repoFullName={repoFullName}
                headSha={headSha}
              />
            ))}
          </ul>
        )}
      </div>
    </Card>
  );
}
