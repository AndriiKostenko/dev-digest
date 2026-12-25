/* FindingsPanel — severity counters/filter + hide-low-confidence + j/k
   navigation + FindingCard list, wiring the accept/dismiss action hook (A2). */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { Toggle, EmptyState } from "@devdigest/ui";
import type { EvalCaseDraft, FindingRecord, Severity } from "@devdigest/shared";
import { countBySeverity } from "@/lib/severity";
import { FindingCard } from "@/components/findings/FindingCard";
import { EvalCaseEditor } from "@/components/evals/EvalCaseEditor";
import { useEvalCaseDraft } from "@/lib/hooks/evals";
import { SeverityFilter } from "../SeverityFilter";
import { useFindingAction } from "../../../../../../../lib/hooks/reviews";
import { PANEL_ATTR } from "./constants";
import { useFindingShortcuts } from "./hooks/useFindingShortcuts";
import { filterByConfidence, visibleFindings } from "./helpers";
import { s } from "./styles";

export function FindingsPanel({
  findings,
  prId,
  repoFullName,
  headSha,
  evalEnabled = false,
}: {
  findings: FindingRecord[];
  prId: string;
  repoFullName?: string | null;
  headSha?: string | null;
  /** The run's review belongs to an agent, so its findings can become eval cases (SPEC-05 AC-1). */
  evalEnabled?: boolean;
}) {
  const t = useTranslations("prReview");
  const action = useFindingAction();
  // The draft is the mutation's result: the editor is open exactly while it holds one. A 422
  // leaves it empty (the global MutationCache toasts the reason, AC-7).
  const draft = useEvalCaseDraft();
  // `isPending` reaches the render a tick late; the ref keeps a double click to one request (AC-3).
  const requesting = React.useRef(false);
  const requestDraft = (findingId: string) => {
    if (requesting.current || draft.isPending) return;
    requesting.current = true;
    draft.mutate(findingId, {
      onSettled: () => {
        requesting.current = false;
      },
    });
  };
  const [hideLow, setHideLow] = React.useState(false);
  const [severity, setSeverity] = React.useState<Severity | null>(null);
  const [focusIdx, setFocusIdx] = React.useState(0);

  // Counters follow the confidence filter (but not the severity one), so a
  // counter always equals the number of cards its click leaves in the list.
  const counts = React.useMemo(
    () => countBySeverity(filterByConfidence(findings, hideLow)),
    [findings, hideLow],
  );
  const shown = React.useMemo(
    () => visibleFindings(findings, { hideLow, severity }),
    [findings, hideLow, severity],
  );

  // A filter change re-shapes the list — move keyboard focus back to the top so
  // j/k/a/d act on a visible card.
  const changeHideLow = (next: boolean) => {
    setHideLow(next);
    setFocusIdx(0);
  };
  const changeSeverity = (next: Severity | null) => {
    setSeverity(next);
    setFocusIdx(0);
  };

  // j/k navigation + a/d shortcuts on the focused finding (keyboard).
  const rootRef = useFindingShortcuts({
    count: shown.length,
    setFocusIdx,
    onAction: (act) => {
      const focused = shown[focusIdx];
      if (focused) action.mutate({ findingId: focused.id, action: act, prId });
    },
  });

  return (
    <div ref={rootRef} {...{ [PANEL_ATTR]: "" }}>
      <div style={s.toolbar}>
        <SeverityFilter counts={counts} active={severity} onChange={changeSeverity} />
        <div style={s.toggleGroup}>
          {t("panel.hideLowConfidence")}
          <Toggle on={hideLow} onChange={changeHideLow} size={16} />
        </div>
      </div>

      <div style={s.list}>
        {shown.length === 0 ? (
          <EmptyState icon="Filter" title={t("panel.noMatchTitle")} body={t("panel.noMatchBody")} />
        ) : (
          shown.map((f, i) => (
            <FindingCard
              key={f.id}
              f={f}
              focused={i === focusIdx}
              defaultExpanded={i === 0}
              pending={action.isPending}
              repoFullName={repoFullName}
              headSha={headSha}
              onAction={(act) => action.mutate({ findingId: f.id, action: act, prId })}
              onTurnIntoEvalCase={evalEnabled ? () => requestDraft(f.id) : undefined}
            />
          ))
        )}
      </div>
      {draft.data && <DraftEditor draft={draft.data} onClose={() => draft.reset()} />}
    </div>
  );
}

/** The case editor prefilled from a draft; "Open existing case" goes to the agent's Evals tab. */
function DraftEditor({ draft, onClose }: { draft: EvalCaseDraft; onClose: () => void }) {
  const router = useRouter();
  return (
    <EvalCaseEditor
      agentId={draft.agent_id}
      agentName={draft.agent_name}
      draft={draft}
      onClose={onClose}
      onOpenExisting={() => router.push(`/agents/${encodeURIComponent(draft.agent_id)}?tab=evals`)}
    />
  );
}
