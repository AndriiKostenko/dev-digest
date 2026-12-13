/* BriefSummaryCard — the PR brief's summary (SPEC-04): one model call on demand, shown as
   plain text with its model and age, a stale badge, the inputs it was built without, and a
   Regenerate icon button. Errors of the POST are toasted by the global MutationCache. */
"use client";

import React from "react";
import { useFormatter, useNow, useTranslations } from "next-intl";
import type { BriefInput } from "@devdigest/shared";
import { Badge, Button, Card, ErrorState, Icon, Skeleton } from "@devdigest/ui";
import { useGenerateBrief, usePrBrief } from "@/lib/hooks/brief";
import { shortSha } from "../../helpers";
import { s } from "./styles";

/** How often the "Generated … ago" text re-renders. */
const NOW_UPDATE_INTERVAL_MS = 60_000;

/** Inputs the brief was built without, in API order (AC-14). */
function incompleteInputs(inputs: BriefInput[]): BriefInput[] {
  return inputs.filter((i) => i.status === "missing" || i.status === "truncated");
}

export function BriefSummaryCard({ prId }: { prId: string }) {
  const t = useTranslations("brief.summary");
  const format = useFormatter();
  const now = useNow({ updateInterval: NOW_UPDATE_INTERVAL_MS });
  const query = usePrBrief(prId);
  const generate = useGenerateBrief(prId);
  const pending = generate.isPending;

  if (query.isPending) {
    return (
      <Card>
        <div role="status" aria-busy="true" style={s.skeleton}>
          <Skeleton height={18} width={200} />
          <Skeleton height={60} />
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

  const generating = pending && (
    <span role="status" style={s.generating}>
      {t("generating")}
    </span>
  );

  const { brief, stale, current_head_sha } = query.data;

  if (!brief) {
    return (
      <Card>
        <div style={s.empty}>
          <div style={s.emptyText}>
            <span style={s.emptyTitle}>{t("empty")}</span>
            <span style={s.emptyHint}>{t("emptyHint")}</span>
            {generating}
          </div>
          <Button kind="primary" icon="Sparkles" loading={pending} disabled={pending} onClick={() => generate.mutate()}>
            {t("generate")}
          </Button>
        </div>
      </Card>
    );
  }

  const incomplete = incompleteInputs(brief.inputs);
  const when = format.relativeTime(new Date(brief.generated_at), now);

  return (
    <Card>
      <div style={s.card}>
        <div style={s.header}>
          <span style={s.title}>
            <Icon.Sparkles size={15} style={s.titleIcon} />
            {t("title")}
          </span>
          {stale && (
            <>
              <Badge color="var(--warn)" bg="var(--warn-bg)" icon="Clock">
                {t("stale")}
              </Badge>
              <span style={s.staleDetail}>
                {t("staleDetail", {
                  generated: shortSha(brief.head_sha) || t("unknownSha"),
                  head: shortSha(current_head_sha) || t("unknownSha"),
                })}
              </span>
            </>
          )}
          <div style={s.headerAction}>
            <Button
              kind="ghost"
              size="sm"
              icon="RefreshCw"
              aria-label={t("regenerate")}
              title={t("regenerate")}
              loading={pending}
              disabled={pending}
              onClick={() => generate.mutate()}
            />
          </div>
        </div>

        {generating}

        <p style={s.summary}>{brief.summary}</p>

        {incomplete.length > 0 && (
          <div role="note" style={s.missing}>
            <Icon.AlertTriangle size={15} style={s.missingIcon} />
            <div>
              <div style={s.missingTitle}>{t("builtWithout")}</div>
              <ul aria-label={t("builtWithout")} style={s.missingList}>
                {incomplete.map((input) => {
                  const label = t(`input.${input.kind}`);
                  const status = t(`status.${input.status}`);
                  return (
                    <li key={input.kind}>
                      {input.reason
                        ? t("inputLine", { label, status, reason: input.reason })
                        : t("inputLineNoReason", { label, status })}
                    </li>
                  );
                })}
              </ul>
            </div>
          </div>
        )}

        <div style={s.footer}>{t("generatedBy", { model: brief.model, when })}</div>
      </div>
    </Card>
  );
}
