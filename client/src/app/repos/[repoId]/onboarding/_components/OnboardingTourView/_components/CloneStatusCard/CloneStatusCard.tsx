/* CloneStatusCard — shown instead of the sections while the repository has no clone:
   "Clone in progress" while a clone job runs (the state query polls, AC-39, AC-44), or
   "Clone missing" with a Resync button (AC-40, AC-41). */
"use client";

import { useTranslations } from "next-intl";
import { Button, Icon } from "@devdigest/ui";
import { s } from "./styles";

export interface CloneStatusCardProps {
  kind: "cloning" | "missing";
  onResync: () => void;
  resyncing: boolean;
}

export function CloneStatusCard({ kind, onResync, resyncing }: CloneStatusCardProps) {
  const t = useTranslations("onboarding.clone");
  const cloning = kind === "cloning";
  const StateIcon = cloning ? Icon.RefreshCw : Icon.AlertTriangle;

  return (
    <div role="status" aria-busy={cloning || undefined} style={s.card}>
      <StateIcon size={20} aria-hidden="true" style={cloning ? s.iconBusy : s.iconWarn} />
      <div style={s.text}>
        <div style={s.title}>{cloning ? t("cloningTitle") : t("missingTitle")}</div>
        <div style={s.body}>{cloning ? t("cloningBody") : t("missingBody")}</div>
      </div>
      {!cloning && (
        <Button kind="primary" icon="RefreshCw" onClick={onResync} loading={resyncing} disabled={resyncing}>
          {resyncing ? t("resyncing") : t("resync")}
        </Button>
      )}
    </div>
  );
}
