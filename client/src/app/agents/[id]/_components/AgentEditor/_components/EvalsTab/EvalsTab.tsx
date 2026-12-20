/* EvalsTab — the agent's regression set (SPEC-05, design 05): metric cards of the latest finished
   run, the eval cases (new / edit / delete), "Run evals", the run history and a run's detail.
   Data only through @/lib/hooks/evals; errors (409 active run, 422 no cases) are toasted by the
   global MutationCache. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button, SectionLabel } from "@devdigest/ui";
import type { Agent, EvalCase } from "@devdigest/shared";
import { EvalCaseEditor } from "@/components/evals/EvalCaseEditor";
import { useDeleteEvalCase, useEvalCases, useEvalRun, useEvalRuns, useStartEvalRun } from "@/lib/hooks/evals";
import { CaseList } from "./_components/CaseList";
import { CompareView } from "./_components/CompareView";
import { MetricCards } from "./_components/MetricCards";
import { RunDetail } from "./_components/RunDetail";
import { RunHistory } from "./_components/RunHistory";
import { latestFinished } from "./helpers";
import { s } from "./styles";

type EditorState = { mode: "new" } | { mode: "edit"; evalCase: EvalCase } | null;

/** The two runs picked for Compare, older first. */
export interface ComparePair {
  base: string;
  head: string;
}

export function EvalsTab({ agent }: { agent: Agent }) {
  const t = useTranslations("eval");
  const ids = React.useId();
  const casesHeadingId = `${ids}-cases`;
  const historyHeadingId = `${ids}-history`;
  const cases = useEvalCases(agent.id);
  const runs = useEvalRuns(agent.id);
  const start = useStartEvalRun(agent.id);
  const del = useDeleteEvalCase(agent.id);
  const [editor, setEditor] = React.useState<EditorState>(null);
  const [openRunId, setOpenRunId] = React.useState<string | null>(null);
  // The two runs picked in the history; CompareView is open while set.
  const [comparePair, setComparePair] = React.useState<ComparePair | null>(null);

  const runList = runs.data ?? [];
  const caseList = cases.data ?? [];
  const { latest } = latestFinished(runList);
  // Case outcomes come from the latest finished run's results (AC-44).
  const lastRun = useEvalRun(latest?.id);
  const running = runList.some((r) => r.status === "running");

  // `isPending` reaches the render a tick late, so a double click could POST twice; the ref
  // makes "Run evals" send once (AC-17).
  const starting = React.useRef(false);
  const runEvals = () => {
    if (starting.current || start.isPending || running) return;
    starting.current = true;
    start.mutate(undefined, {
      onSettled: () => {
        starting.current = false;
      },
    });
  };

  return (
    <div style={s.wrap}>
      <section aria-label={t("evalsTab.metricsTitle")}>
        <SectionLabel icon="Gauge">{t("evalsTab.metricsTitle")}</SectionLabel>
        <MetricCards runs={runList} />
      </section>

      <section aria-labelledby={casesHeadingId}>
        <div style={s.sectionHeader}>
          <h3 id={casesHeadingId} style={s.heading}>
            {t("evalsTab.casesHeading")}
          </h3>
          <div style={s.actions}>
            <Button
              kind="secondary"
              icon="Play"
              loading={start.isPending}
              disabled={running || caseList.length === 0}
              onClick={runEvals}
            >
              {t("history.runEvals")}
            </Button>
            <Button kind="primary" icon="Plus" onClick={() => setEditor({ mode: "new" })}>
              {t("evalsTab.newCase")}
            </Button>
          </div>
        </div>
        {cases.isLoading ? (
          <p style={s.muted}>{t("evalsTab.loadingCases")}</p>
        ) : (
          <CaseList
            cases={caseList}
            lastRun={lastRun.data ?? null}
            onEdit={(evalCase) => setEditor({ mode: "edit", evalCase })}
            onDelete={(caseId) => del.mutate(caseId)}
          />
        )}
      </section>

      <section aria-labelledby={historyHeadingId}>
        <div style={s.sectionHeader}>
          <h3 id={historyHeadingId} style={s.heading}>
            {t("history.heading")}
          </h3>
        </div>
        <RunHistory
          runs={runList}
          onOpen={setOpenRunId}
          onCompare={(base, head) => setComparePair({ base, head })}
        />
      </section>

      {editor && (
        <EvalCaseEditor
          agentId={agent.id}
          agentName={agent.name}
          evalCase={editor.mode === "edit" ? editor.evalCase : undefined}
          onClose={() => setEditor(null)}
        />
      )}
      {openRunId && <RunDetail runId={openRunId} onClose={() => setOpenRunId(null)} />}
      {comparePair && (
        <CompareView base={comparePair.base} head={comparePair.head} onClose={() => setComparePair(null)} />
      )}
    </div>
  );
}
