/* MetricCards — recall, precision, citation accuracy (+ invalid citations) and cases passed of the
   latest `completed` or `partial` run, each with its signed delta to the previous such run. The
   delta carries an arrow glyph and a sign, so it never relies on colour alone (AC-43, AC-29). */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import type { EvalRunSummary } from "@devdigest/shared";
import { deltaDirection, formatRatio, signedDelta, type DeltaUnit } from "@/lib/eval-format";
import { delta, latestFinished } from "../../helpers";
import { s } from "./styles";

function Metric({
  label,
  value,
  change,
  unit,
  sub,
}: {
  label: string;
  value: string;
  /** `undefined` = no previous finished run, so no delta is shown. */
  change: number | null | undefined;
  unit: DeltaUnit;
  sub?: string;
}) {
  return (
    <div style={s.card}>
      <span style={s.label}>{label}</span>
      <div style={s.valueRow}>
        <span style={s.value}>{value}</span>
        {change !== undefined && <span style={s.delta(deltaDirection(change))}>{signedDelta(change, unit)}</span>}
      </div>
      {sub && <span style={s.sub}>{sub}</span>}
    </div>
  );
}

export function MetricCards({ runs }: { runs: readonly EvalRunSummary[] }) {
  const t = useTranslations("eval.metrics");
  const { latest, previous } = latestFinished(runs);
  const m = latest?.metrics;
  if (!latest || !m) return <p style={s.empty}>{t("noFinishedRun")}</p>;

  const p = previous?.metrics ?? null;
  // No previous finished run → no delta at all (undefined), not "—".
  const change = (a: number | null, b: number | null | undefined) => (p ? delta(a, b) : undefined);

  return (
    <div>
      <div style={s.grid}>
        <Metric label={t("recall")} value={formatRatio(m.recall)} change={change(m.recall, p?.recall)} unit="ratio" />
        <Metric
          label={t("precision")}
          value={formatRatio(m.precision)}
          change={change(m.precision, p?.precision)}
          unit="ratio"
        />
        <Metric
          label={t("citation")}
          value={formatRatio(m.citation_accuracy)}
          change={change(m.citation_accuracy, p?.citation_accuracy)}
          unit="ratio"
          sub={t("invalidCitations", { count: m.invalid_citations })}
        />
        <Metric
          label={t("casesPassed")}
          value={`${m.cases_passed}/${m.cases_total}`}
          change={change(m.cases_passed, p?.cases_passed)}
          unit="count"
        />
      </div>
      {latest.status === "partial" && (
        <p style={s.scope}>{t("partialScope", { scored: m.cases_scored, total: m.cases_total })}</p>
      )}
    </div>
  );
}
