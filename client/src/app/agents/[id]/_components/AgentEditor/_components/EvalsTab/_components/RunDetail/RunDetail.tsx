/* RunDetail — one run's case results: expectation outcomes, classified findings
   (file:lines, severity, title, class) and dropped citations with the drop reason (AC-45).
   Everything comes from the model or the case and is untrusted: rendered as plain text only. */
"use client";

import React from "react";
import { useFormatter, useTranslations } from "next-intl";
import { Modal } from "@devdigest/ui";
import type { EvalCaseResult } from "@devdigest/shared";
import { useEvalRun } from "@/lib/hooks/evals";
import { s } from "./styles";

const MODAL_WIDTH = 860;

const lines = (start: number, end?: number) => (end === undefined || end === start ? `${start}` : `${start}-${end}`);

function ResultCard({ result }: { result: EvalCaseResult }) {
  const t = useTranslations("eval.runDetail");
  return (
    <section style={s.caseCard} aria-label={result.case_name}>
      <div style={s.caseHeader}>
        <span className="mono" style={s.caseName}>
          {result.case_name}
        </span>
        {result.status === "error" ? (
          <span style={s.verdict("crit")}>{t("caseError", { error: result.error ?? "" })}</span>
        ) : (
          <span style={s.verdict(result.pass ? "ok" : "crit")}>{result.pass ? t("passed") : t("failed")}</span>
        )}
      </div>

      <div style={s.sectionLabel}>{t("expectations")}</div>
      {result.expectations.length === 0 ? (
        <p style={s.muted}>{t("none")}</p>
      ) : (
        <ul style={s.list}>
          {result.expectations.map(({ expectation: e, outcome }, i) => (
            <li key={i}>
              {`${e.kind} ${e.file}:${lines(e.start_line, e.end_line)} — ${t(`outcome.${outcome}`)}`}
            </li>
          ))}
        </ul>
      )}

      <div style={s.sectionLabel}>{t("findings")}</div>
      {result.findings.length === 0 ? (
        <p style={s.muted}>{t("none")}</p>
      ) : (
        <ul style={s.list}>
          {result.findings.map((f, i) => (
            <li key={i}>
              {`${f.file}:${lines(f.start_line, f.end_line)} · ${f.severity} · ${f.title} — ${t(`class.${f.class}`)}`}
            </li>
          ))}
        </ul>
      )}

      <div style={s.sectionLabel}>{t("dropped")}</div>
      {result.dropped.length === 0 ? (
        <p style={s.muted}>{t("none")}</p>
      ) : (
        <ul style={s.list}>
          {result.dropped.map((d, i) => (
            <li key={i}>{`${d.file}:${lines(d.start_line, d.end_line)} · ${d.title} — ${d.reason}`}</li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function RunDetail({ runId, onClose }: { runId: string; onClose: () => void }) {
  const t = useTranslations("eval.runDetail");
  const format = useFormatter();
  const { data: run, isLoading } = useEvalRun(runId);

  const title = run
    ? t("title", {
        version: run.agent_version,
        date: format.dateTime(new Date(run.started_at), { dateStyle: "medium", timeStyle: "short" }),
      })
    : t("loading");

  return (
    <Modal width={MODAL_WIDTH} title={title} onClose={onClose}>
      <div style={s.body}>
        {isLoading && <p style={s.muted}>{t("loading")}</p>}
        {run?.error && <p style={s.error}>{t("runError", { error: run.error })}</p>}
        {run?.results.map((r, i) => <ResultCard key={r.case_id ?? `snapshot-${i}`} result={r} />)}
      </div>
    </Modal>
  );
}
