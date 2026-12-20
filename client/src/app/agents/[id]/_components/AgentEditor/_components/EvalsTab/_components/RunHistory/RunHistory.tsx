/* RunHistory — the agent's eval runs, newest first (≤ 50), a running run on top with its progress
   (AC-42, AC-46, AC-47). Only `completed`/`partial` runs can be selected; Compare is enabled at
   exactly two (AC-48). Costs read "≥" when some case cost is unknown (AC-27). */
"use client";

import React from "react";
import { useFormatter, useTranslations } from "next-intl";
import { Button } from "@devdigest/ui";
import type { EvalRunSummary } from "@devdigest/shared";
import { formatCost, formatRatio, shortHash } from "@/lib/eval-format";
import { historyRows, selectableRun } from "../../helpers";
import { s } from "./styles";

const COMPARE_COUNT = 2;

function RunRow({
  run,
  selected,
  onToggle,
  onOpen,
}: {
  run: EvalRunSummary;
  selected: boolean;
  onToggle: () => void;
  onOpen: () => void;
}) {
  const t = useTranslations("eval");
  const format = useFormatter();
  const m = run.metrics;
  const version = t("history.versionLabel", { version: run.agent_version });
  return (
    <tr>
      <td style={s.td}>
        <input
          type="checkbox"
          style={s.checkbox}
          aria-label={t("history.selectRun", { version: run.agent_version })}
          checked={selected}
          disabled={!selectableRun(run)}
          onChange={() => {
            if (selectableRun(run)) onToggle();
          }}
        />
      </td>
      <td style={s.td}>
        <button
          type="button"
          style={s.open}
          aria-label={t("history.openRun", { version: run.agent_version })}
          onClick={onOpen}
        >
          {format.dateTime(new Date(run.started_at), { dateStyle: "medium", timeStyle: "short" })}
        </button>
      </td>
      <td style={s.td}>{version}</td>
      <td style={s.td} className="mono">
        {run.model}
      </td>
      <td style={s.td} className="mono">
        {shortHash(run.prompt_sha256)}
      </td>
      <td style={s.td}>{t("history.versionLabel", { version: run.dataset_version })}</td>
      <td style={s.td}>{formatRatio(m?.recall)}</td>
      <td style={s.td}>{formatRatio(m?.precision)}</td>
      <td style={s.td}>{formatRatio(m?.citation_accuracy)}</td>
      <td style={s.td}>{m ? m.invalid_citations : "—"}</td>
      <td style={s.td}>{m ? `${m.cases_passed}/${m.cases_total}` : "—"}</td>
      <td style={s.td}>{formatCost(run.cost_usd, run.cost_complete)}</td>
      <td style={s.td}>
        {run.status === "running" ? (
          <span style={s.running}>
            {t("history.runningProgress", { done: run.progress.done, total: run.progress.total })}
          </span>
        ) : (
          t(`status.${run.status}`)
        )}
      </td>
    </tr>
  );
}

export function RunHistory({
  runs,
  onOpen,
  onCompare,
}: {
  runs: readonly EvalRunSummary[];
  onOpen: (runId: string) => void;
  /** Two finished runs, older first (the server orders them again, AC-49). */
  onCompare: (baseId: string, headId: string) => void;
}) {
  const t = useTranslations("eval.history");
  const [picked, setPicked] = React.useState<readonly string[]>([]);
  const rows = historyRows(runs);
  // A run that left the list or stopped being selectable is dropped from the selection.
  const selected = picked.filter((id) => rows.some((r) => r.id === id && selectableRun(r)));

  if (rows.length === 0) return <p style={s.empty}>{t("empty")}</p>;

  const toggle = (id: string) =>
    setPicked(selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id]);

  const compare = () => {
    if (selected.length !== COMPARE_COUNT) return;
    // Rows are newest first, so the later row is the older run.
    const [head, base] = rows.filter((r) => selected.includes(r.id));
    if (base && head) onCompare(base.id, head.id);
  };

  const headers = [
    "",
    t("startedAt"),
    t("version"),
    t("model"),
    t("prompt"),
    t("dataset"),
    t("recall"),
    t("precision"),
    t("citation"),
    t("invalid"),
    t("passed"),
    t("cost"),
    t("status"),
  ];

  return (
    <div>
      <div style={s.toolbar}>
        <Button kind="secondary" size="sm" icon="ArrowRight" disabled={selected.length !== COMPARE_COUNT} onClick={compare}>
          {t("compare")}
        </Button>
      </div>
      <div style={s.scroll}>
        <table style={s.table}>
          <thead>
            <tr>
              {headers.map((h, i) => (
                <th key={i} style={s.th}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((run) => (
              <RunRow
                key={run.id}
                run={run}
                selected={selected.includes(run.id)}
                onToggle={() => toggle(run.id)}
                onOpen={() => onOpen(run.id)}
              />
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
