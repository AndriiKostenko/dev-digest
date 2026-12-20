/* CompareView — two finished runs of one agent, older → newer (SPEC-05, design 04): recall,
   precision, citation accuracy and cost as `old → new` with a signed delta (AC-49), a line diff of
   the system prompts (AC-50), model/provider/strategy/skill changes (AC-51), a different-dataset
   warning (AC-52), the cases whose result flipped (AC-53) and scored counts for partial runs
   (AC-56). No "Promote" action (AC-55). Prompts and case names are untrusted: text nodes only. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button, Modal } from "@devdigest/ui";
import type { EvalRunComparison } from "@devdigest/shared";
import { useEvalCompare } from "@/lib/hooks/evals";
import { deltaDirection, formatCost, formatRatio, signedDelta, type DeltaUnit } from "@/lib/eval-format";
import { DIFF_PREFIX, linePromptDiff, showScoredCounts } from "./helpers";
import { s, type DeltaTone } from "./styles";

const MODAL_WIDTH = 900;

function Metric({
  label,
  from,
  to,
  change,
  unit,
  tone = "higherIsBetter",
}: {
  label: string;
  from: string;
  to: string;
  change: number | null;
  unit: DeltaUnit;
  tone?: DeltaTone;
}) {
  return (
    <div style={s.card} role="group" aria-label={label}>
      <span style={s.label}>{label}</span>
      <div style={s.valueRow}>
        <span style={s.oldValue}>{from}</span>
        <span style={s.oldValue} aria-hidden="true">
          →
        </span>
        <span style={s.newValue}>{to}</span>
        <span style={s.delta(deltaDirection(change), tone)}>{signedDelta(change, unit)}</span>
      </div>
    </div>
  );
}

function PromptDiff({ cmp }: { cmp: EvalRunComparison }) {
  const t = useTranslations("eval.compare");
  const prompt = cmp.config_diff.prompt;
  return (
    <section aria-label={t("promptDiff")}>
      <h4 style={s.sectionLabel}>{t("promptDiff")}</h4>
      {prompt ? (
        <>
          <div style={s.legend}>
            <span>{`${DIFF_PREFIX.del.trim()} ${t("oldLabel", { version: cmp.base.agent_version })}`}</span>
            <span>{`${DIFF_PREFIX.add.trim()} ${t("newLabel", { version: cmp.head.agent_version })}`}</span>
          </div>
          <pre className="mono" style={s.diff} data-testid="prompt-diff">
            {linePromptDiff(prompt.base, prompt.head).map((line, i) => (
              <span key={i} style={s.diffLine(line.op)}>
                {`${DIFF_PREFIX[line.op]}${line.text}`}
              </span>
            ))}
          </pre>
        </>
      ) : (
        <p style={s.muted}>{t("promptUnchanged")}</p>
      )}
    </section>
  );
}

function ConfigChanges({ cmp }: { cmp: EvalRunComparison }) {
  const t = useTranslations("eval.compare");
  const { base, head, config_diff: d } = cmp;
  const items: string[] = [];
  if (d.provider_changed) items.push(t("providerChanged", { base: base.provider, head: head.provider }));
  if (d.model_changed) items.push(t("modelChanged", { base: base.model, head: head.model }));
  if (d.strategy_changed) items.push(t("strategyChanged"));
  for (const sk of d.skills.added) items.push(t("skillAdded", { name: sk.name }));
  for (const sk of d.skills.removed) items.push(t("skillRemoved", { name: sk.name }));
  for (const sk of d.skills.version_changed) items.push(t("skillVersionChanged", { name: sk.name }));

  return (
    <section aria-label={t("configChanges")}>
      <h4 style={s.sectionLabel}>{t("configChanges")}</h4>
      {items.length === 0 ? (
        <p style={s.muted}>{t("noConfigChanges")}</p>
      ) : (
        <ul style={s.list}>
          {items.map((text, i) => (
            <li key={i}>{text}</li>
          ))}
        </ul>
      )}
    </section>
  );
}

function CaseChanges({ cmp }: { cmp: EvalRunComparison }) {
  const t = useTranslations("eval.compare");
  const verdict = (pass: boolean) => (pass ? t("passed") : t("failed"));
  return (
    <section aria-label={t("caseChanges")}>
      <h4 style={s.sectionLabel}>{t("caseChanges")}</h4>
      {cmp.case_changes.length === 0 ? (
        <p style={s.muted}>{t("noCaseChanges")}</p>
      ) : (
        <ul style={s.list}>
          {cmp.case_changes.map((c) => (
            <li key={c.case_id}>
              {t("caseFlip", { name: c.name, from: verdict(c.base_pass), to: verdict(c.head_pass) })}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Comparison({ cmp }: { cmp: EvalRunComparison }) {
  const t = useTranslations("eval");
  const { base, head, deltas } = cmp;
  const bm = base.metrics;
  const hm = head.metrics;
  return (
    <>
      {!cmp.same_dataset && (
        <p role="alert" style={s.warning}>
          {t("compare.differentDatasets", { base: base.dataset_version, head: head.dataset_version })}
        </p>
      )}
      <div style={s.grid}>
        <Metric
          label={t("metrics.recall")}
          from={formatRatio(bm?.recall)}
          to={formatRatio(hm?.recall)}
          change={deltas.recall}
          unit="ratio"
        />
        <Metric
          label={t("metrics.precision")}
          from={formatRatio(bm?.precision)}
          to={formatRatio(hm?.precision)}
          change={deltas.precision}
          unit="ratio"
        />
        <Metric
          label={t("metrics.citation")}
          from={formatRatio(bm?.citation_accuracy)}
          to={formatRatio(hm?.citation_accuracy)}
          change={deltas.citation_accuracy}
          unit="ratio"
        />
        <Metric
          label={t("metrics.cost")}
          from={formatCost(base.cost_usd, base.cost_complete)}
          to={formatCost(head.cost_usd, head.cost_complete)}
          change={deltas.cost_usd}
          unit="usd"
          tone="lowerIsBetter"
        />
      </div>
      {showScoredCounts(base, head) && (
        <p style={s.muted}>
          {t("compare.scoredCounts", {
            base: bm?.cases_scored ?? 0,
            baseTotal: bm?.cases_total ?? base.progress.total,
            head: hm?.cases_scored ?? 0,
            headTotal: hm?.cases_total ?? head.progress.total,
          })}
        </p>
      )}
      <PromptDiff cmp={cmp} />
      <ConfigChanges cmp={cmp} />
      <CaseChanges cmp={cmp} />
    </>
  );
}

export function CompareView({ base, head, onClose }: { base: string; head: string; onClose: () => void }) {
  const t = useTranslations("eval.compare");
  const { data: cmp, isLoading, error } = useEvalCompare(base, head);

  const title = cmp
    ? t("title", { base: cmp.base.agent_version, head: cmp.head.agent_version })
    : t("loading");

  return (
    <Modal
      width={MODAL_WIDTH}
      title={title}
      subtitle={t("subtitle")}
      onClose={onClose}
      footer={
        <Button kind="secondary" onClick={onClose}>
          {t("close")}
        </Button>
      }
    >
      <div style={s.body}>
        {isLoading && <p style={s.muted}>{t("loading")}</p>}
        {error && (
          <p role="alert" style={s.error}>
            {t("loadError", { error: error.message })}
          </p>
        )}
        {cmp && <Comparison cmp={cmp} />}
      </div>
    </Modal>
  );
}
