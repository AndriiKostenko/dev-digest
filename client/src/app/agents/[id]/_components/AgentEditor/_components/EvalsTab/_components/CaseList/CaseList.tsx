/* CaseList — the agent's eval cases: name, expectation summary and the outcome in the latest
   finished run (AC-44), with edit and a confirmed delete (AC-16). Case text is plain text. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button, IconBtn, Modal } from "@devdigest/ui";
import type { EvalCase, EvalRunDetail } from "@devdigest/shared";
import { caseOutcome, expectationCounts, type CaseOutcome } from "../../helpers";
import { s } from "./styles";

function OutcomeText({ outcome }: { outcome: CaseOutcome }) {
  const t = useTranslations("eval");
  switch (outcome.kind) {
    case "passed":
      return <span style={s.outcome("ok")}>{t("cases.passed")}</span>;
    case "failed":
      return (
        <span style={s.outcome("crit")}>
          {t("cases.failedExpected", { expected: outcome.expected, got: outcome.got })}
        </span>
      );
    case "error":
      return <span style={s.outcome("crit")}>{t("cases.error")}</span>;
    case "not_in_last_run":
      return <span style={s.outcome("muted")}>{t("cases.notInLastRun")}</span>;
    default:
      return <span style={s.outcome("muted")}>{t("evalsTab.neverRun")}</span>;
  }
}

function ConfirmDelete({ evalCase, onCancel, onConfirm }: { evalCase: EvalCase; onCancel: () => void; onConfirm: () => void }) {
  const t = useTranslations("eval.cases");
  return (
    <Modal
      width={440}
      title={t("deleteTitle")}
      onClose={onCancel}
      footer={
        <div style={s.dialogFooter}>
          <Button kind="ghost" onClick={onCancel}>
            {t("cancel")}
          </Button>
          <Button kind="danger" icon="Trash" onClick={onConfirm}>
            {t("deleteConfirm")}
          </Button>
        </div>
      }
    >
      <p style={s.dialogBody}>{t("deleteBody", { name: evalCase.name })}</p>
    </Modal>
  );
}

export function CaseList({
  cases,
  lastRun,
  onEdit,
  onDelete,
}: {
  cases: readonly EvalCase[];
  /** Detail of the latest `completed`/`partial` run, or `null` when there is none. */
  lastRun: EvalRunDetail | null;
  onEdit: (evalCase: EvalCase) => void;
  onDelete: (caseId: string) => void;
}) {
  const t = useTranslations("eval");
  const [confirming, setConfirming] = React.useState<EvalCase | null>(null);

  if (cases.length === 0) return <p style={s.empty}>{t("evalsTab.emptyCases")}</p>;

  return (
    <>
      <ul style={s.list} aria-label={t("evalsTab.casesHeading")}>
        {cases.map((c) => {
          const counts = expectationCounts(c.expectations);
          const summary =
            counts.mustFind + counts.mustNotFlag === 0
              ? t("cases.expectClean")
              : t("cases.expectSummary", { mustFind: counts.mustFind, mustNotFlag: counts.mustNotFlag });
          return (
            <li key={c.id} style={s.row}>
              <div style={s.main}>
                <span className="mono" style={s.name}>
                  {c.name}
                </span>
                <OutcomeText outcome={caseOutcome(c, lastRun)} />
              </div>
              <span style={s.summary}>{summary}</span>
              <div style={s.actions}>
                <IconBtn icon="Edit" label={t("evalsTab.editCase", { name: c.name })} onClick={() => onEdit(c)} />
                <IconBtn
                  icon="Trash"
                  label={t("evalsTab.deleteCase", { name: c.name })}
                  danger
                  onClick={() => setConfirming(c)}
                />
              </div>
            </li>
          );
        })}
      </ul>
      {confirming && (
        <ConfirmDelete
          evalCase={confirming}
          onCancel={() => setConfirming(null)}
          onConfirm={() => {
            onDelete(confirming.id);
            setConfirming(null);
          }}
        />
      )}
    </>
  );
}
