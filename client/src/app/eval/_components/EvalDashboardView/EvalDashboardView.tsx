/* /eval — Eval Dashboard (SPEC-05, design 02): every agent with at least one eval case and its
   latest run ("never run" otherwise, AC-58), the 20 most recent runs across agents with a status
   label (AC-59), and the empty state (AC-61). A row opens the agent's Evals tab (AC-60).
   Agent and case names are user text: rendered as text nodes only. */
"use client";

import React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useFormatter, useTranslations } from "next-intl";
import { ErrorState, SectionLabel } from "@devdigest/ui";
import type { EvalDashboard, EvalRunSummary } from "@devdigest/shared";
import { AppShell } from "@/components/app-shell";
import { useEvalDashboard } from "@/lib/hooks/evals";
import { formatRatio } from "@/lib/eval-format";
import { s } from "./styles";

type DashboardAgent = EvalDashboard["agents"][number];

const evalsHref = (agentId: string) => `/agents/${encodeURIComponent(agentId)}?tab=evals`;

/** A row that opens the agent's Evals tab on click; the name cell holds the keyboard-reachable link. */
function useOpenAgent() {
  const router = useRouter();
  return (agentId: string) => router.push(evalsHref(agentId));
}

function AgentLink({ agentId, name }: { agentId: string; name: string }) {
  return (
    <Link href={evalsHref(agentId)} style={s.nameLink} onClick={(e) => e.stopPropagation()}>
      {name}
    </Link>
  );
}

function useRunCells() {
  const t = useTranslations("eval.dashboardView");
  const format = useFormatter();
  return {
    date: (run: EvalRunSummary) =>
      format.dateTime(new Date(run.started_at), { dateStyle: "medium", timeStyle: "short" }),
    version: (run: EvalRunSummary) => t("versionLabel", { version: run.agent_version }),
    passed: (run: EvalRunSummary) =>
      run.metrics ? t("passedCount", { passed: run.metrics.cases_passed, total: run.metrics.cases_total }) : "—",
  };
}

function AgentsTable({ agents }: { agents: readonly DashboardAgent[] }) {
  const t = useTranslations("eval.dashboardView");
  const open = useOpenAgent();
  const cells = useRunCells();
  return (
    <div style={s.tableWrap}>
      <table style={s.table}>
        <thead>
          <tr>
            <th style={s.th}>{t("agent")}</th>
            <th style={s.th}>{t("model")}</th>
            <th style={s.th}>{t("cases")}</th>
            <th style={s.th}>{t("version")}</th>
            <th style={s.th}>{t("date")}</th>
            <th style={s.th}>{t("passed")}</th>
            <th style={s.th}>{t("recall")}</th>
            <th style={s.th}>{t("precision")}</th>
            <th style={s.th}>{t("citation")}</th>
          </tr>
        </thead>
        <tbody>
          {agents.map((a) => {
            const run = a.last_run;
            return (
              <tr key={a.agent_id} style={s.row} onClick={() => open(a.agent_id)}>
                <td style={s.td}>
                  <AgentLink agentId={a.agent_id} name={a.name} />
                </td>
                <td style={{ ...s.td, ...s.mono }}>{a.model}</td>
                <td style={s.td}>{a.cases_total}</td>
                {run ? (
                  <>
                    <td style={s.td}>{cells.version(run)}</td>
                    <td style={s.td}>{cells.date(run)}</td>
                    <td style={s.td}>{cells.passed(run)}</td>
                    <td style={s.td}>{formatRatio(run.metrics?.recall)}</td>
                    <td style={s.td}>{formatRatio(run.metrics?.precision)}</td>
                    <td style={s.td}>{formatRatio(run.metrics?.citation_accuracy)}</td>
                  </>
                ) : (
                  <td style={s.td} colSpan={6}>
                    {t("neverRun")}
                  </td>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function RecentRunsTable({ runs }: { runs: readonly EvalRunSummary[] }) {
  const t = useTranslations("eval");
  const open = useOpenAgent();
  const cells = useRunCells();
  return (
    <div style={s.tableWrap}>
      <table style={s.table}>
        <thead>
          <tr>
            <th style={s.th}>{t("dashboardView.agent")}</th>
            <th style={s.th}>{t("dashboardView.date")}</th>
            <th style={s.th}>{t("dashboardView.version")}</th>
            <th style={s.th}>{t("dashboardView.recall")}</th>
            <th style={s.th}>{t("dashboardView.precision")}</th>
            <th style={s.th}>{t("dashboardView.citation")}</th>
            <th style={s.th}>{t("dashboardView.passed")}</th>
            <th style={s.th}>{t("dashboardView.status")}</th>
          </tr>
        </thead>
        <tbody>
          {runs.map((run) => (
            <tr key={run.id} style={s.row} onClick={() => open(run.agent_id)}>
              <td style={s.td}>
                <AgentLink agentId={run.agent_id} name={run.agent_name} />
              </td>
              <td style={s.td}>{cells.date(run)}</td>
              <td style={s.td}>{cells.version(run)}</td>
              <td style={s.td}>{formatRatio(run.metrics?.recall)}</td>
              <td style={s.td}>{formatRatio(run.metrics?.precision)}</td>
              <td style={s.td}>{formatRatio(run.metrics?.citation_accuracy)}</td>
              <td style={s.td}>{cells.passed(run)}</td>
              <td style={s.td}>
                <span style={s.status(run.status)}>{t(`status.${run.status}`)}</span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function EvalDashboardView() {
  const t = useTranslations("eval");
  const { data, isLoading, isError, refetch } = useEvalDashboard();
  const agents = data?.agents ?? [];
  const recent = (data?.recent_runs ?? []).slice(0, 20);

  return (
    <AppShell crumb={[{ label: t("page.crumbSkillsLab") }, { label: t("page.crumbEvalDashboard") }]}>
      <div style={s.page}>
        <header>
          <h1 style={s.h1}>{t("dashboardView.title")}</h1>
          <p style={s.subtitle}>{t("dashboardView.subtitle")}</p>
        </header>

        {isLoading && <p style={s.muted}>{t("dashboardView.loading")}</p>}
        {isError && <ErrorState body={t("dashboardView.loadError")} onRetry={() => refetch()} />}
        {data && agents.length === 0 && <p style={s.empty}>{t("dashboardView.empty")}</p>}

        {agents.length > 0 && (
          <section aria-label={t("dashboardView.agentsHeading")}>
            <SectionLabel icon="Cpu">{t("dashboardView.agentsHeading")}</SectionLabel>
            <AgentsTable agents={agents} />
          </section>
        )}

        {recent.length > 0 && (
          <section aria-label={t("dashboardView.recentHeading")}>
            <SectionLabel icon="History">{t("dashboardView.recentHeading")}</SectionLabel>
            <RecentRunsTable runs={recent} />
          </section>
        )}
      </div>
    </AppShell>
  );
}
