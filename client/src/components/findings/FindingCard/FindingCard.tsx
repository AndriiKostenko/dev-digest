/* FindingCard — ported from findings.jsx (createElement → TSX).
   Severity icon+label, category, file:line, confidence, markdown rationale +
   suggestion, accept/dismiss actions. Accept/dismiss reflect persisted
   timestamps. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import {
  Icon,
  SeverityBadge,
  CategoryTag,
  MonoLink,
  ConfidenceNum,
  Button,
  Markdown,
  Badge,
  type Severity,
  type Category,
} from "@devdigest/ui";
import type { FindingRecord, FindingActionKind } from "@devdigest/shared";
import { SEV_COLOR, SEV_COLOR_FALLBACK } from "./constants";
import { lineLabel } from "./helpers";
import { githubBlobUrl } from "@/lib/github-urls";
import { s } from "./styles";

export function FindingCard({
  f,
  focused,
  defaultExpanded,
  onAction,
  pending,
  repoFullName,
  headSha,
  onTurnIntoEvalCase,
}: {
  f: FindingRecord;
  focused?: boolean;
  defaultExpanded?: boolean;
  onAction?: (action: FindingActionKind, reply?: string) => void;
  pending?: boolean;
  repoFullName?: string | null;
  headSha?: string | null;
  /** Shows "Turn into eval case" (SPEC-05 AC-1); set only when the review belongs to an agent. */
  onTurnIntoEvalCase?: () => void;
}) {
  const t = useTranslations("prReview");
  const [expanded, setExpanded] = React.useState(defaultExpanded ?? false);
  const sevColor = SEV_COLOR[f.severity] ?? SEV_COLOR_FALLBACK;
  const fileHref =
    repoFullName && headSha
      ? githubBlobUrl(repoFullName, headSha, f.file, f.start_line, f.end_line)
      : undefined;
  const accepted = !!f.accepted_at;
  const dismissed = !!f.dismissed_at;
  const muted = accepted || dismissed;

  return (
    <div data-finding-id={f.id} style={s.card(!!focused, sevColor, muted)}>
      <div onClick={() => setExpanded((e) => !e)} style={s.header}>
        <div style={s.badgeWrap}>
          <SeverityBadge severity={f.severity as Severity} compact />
        </div>
        <div style={s.headerMain}>
          <div style={s.titleRow}>
            <span style={s.title(muted, dismissed)}>{f.title}</span>
            <CategoryTag category={f.category as Category} />
            {accepted && <span style={s.acceptedTag}>{t("finding.accepted")}</span>}
            {dismissed && <span style={s.dismissedTag}>{t("finding.dismissed")}</span>}
            {f.scope === "out" && (
              // A status label, not a control (Chip renders a button). The hint is for screen readers only;
              // no title, so it is not announced twice.
              <Badge icon="Target">
                {t("finding.outOfScope")}
                <span style={s.srOnly}>{t("finding.outOfScopeHint")}</span>
              </Badge>
            )}
          </div>
          <div style={s.metaRow}>
            <MonoLink href={fileHref}>
              {f.file}:{lineLabel(f)}
            </MonoLink>
            <ConfidenceNum value={f.confidence} />
          </div>
        </div>
        <Icon.ChevronDown size={16} style={s.chevron(expanded)} />
      </div>

      {expanded && (
        <div style={s.body}>
          <div style={s.prose}>
            <Markdown>{f.rationale}</Markdown>
          </div>
          {f.suggestion && (
            <div style={s.suggestionWrap}>
              <div style={s.suggestionLabel}>{t("finding.suggestedFix")}</div>
              <div style={s.prose}>
                <Markdown>{f.suggestion}</Markdown>
              </div>
            </div>
          )}

          <div style={s.actions}>
            <Button
              kind="secondary"
              size="sm"
              icon="Check"
              disabled={pending}
              active={accepted}
              onClick={() => onAction?.("accept")}
            >
              {t("finding.accept")}
            </Button>
            <Button
              kind="ghost"
              size="sm"
              icon="X"
              disabled={pending}
              active={dismissed}
              onClick={() => onAction?.("dismiss")}
            >
              {t("finding.dismiss")}
            </Button>
            {onTurnIntoEvalCase && (
              <TurnIntoEvalCaseButton judged={muted} pending={pending} onClick={onTurnIntoEvalCase} />
            )}
          </div>
        </div>
      )}
    </div>
  );
}

/** Enabled only for an accepted or dismissed finding; otherwise the hint is visible and linked
    through `aria-describedby`, so pointer and screen-reader users both get it (AC-2). */
function TurnIntoEvalCaseButton({
  judged,
  pending,
  onClick,
}: {
  judged: boolean;
  pending?: boolean;
  onClick: () => void;
}) {
  const t = useTranslations("eval.findingAction");
  const hintId = React.useId();
  return (
    <span style={s.evalAction}>
      <Button
        kind="ghost"
        size="sm"
        icon="FlaskConical"
        disabled={!judged || pending}
        aria-describedby={judged ? undefined : hintId}
        onClick={() => {
          if (judged && !pending) onClick();
        }}
      >
        {t("turnIntoCase")}
      </Button>
      {!judged && (
        <span id={hintId} role="tooltip" style={s.evalHint}>
          {t("needsVerdict")}
        </span>
      )}
    </span>
  );
}
