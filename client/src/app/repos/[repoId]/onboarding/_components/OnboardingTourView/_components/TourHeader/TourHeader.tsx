/* TourHeader — "Onboarding for <repo>" title, coverage subtitle, generation time, Share link and
   Generate/Regenerate (AC-6, AC-16, AC-22, AC-35, AC-38, AC-42, AC-67). */
"use client";

import { useFormatter, useNow, useTranslations } from "next-intl";
import { Button } from "@devdigest/ui";
import { useToast } from "@/lib/toast";
import { s } from "./styles";

/** How often "Generated <relative time>" re-renders (ms). */
const NOW_UPDATE_INTERVAL_MS = 60_000;

export interface TourHeaderProps {
  repoName: string;
  /** Translated "Indexed X of Y JS/TS source files", null while loading. */
  coverage: string | null;
  /** ISO time the shown tour was generated; null for a live skeleton. */
  generatedAt: string | null;
  /** A tour is stored → the action reads "Regenerate" instead of "Generate". */
  stored: boolean;
  generating: boolean;
  /** False while the repository has no clone (AC-42). */
  canGenerate: boolean;
  onGenerate: () => void;
}

export function TourHeader({
  repoName,
  coverage,
  generatedAt,
  stored,
  generating,
  canGenerate,
  onGenerate,
}: TourHeaderProps) {
  const t = useTranslations("onboarding.header");
  const format = useFormatter();
  const now = useNow({ updateInterval: NOW_UPDATE_INTERVAL_MS });
  const toast = useToast();

  const shareLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      toast.success(t("linkCopied"));
    } catch {
      toast.error(t("copyFailed"));
    }
  };

  const generated = generatedAt ? new Date(generatedAt) : null;
  const actionLabel = generating ? t("generating") : stored ? t("regenerate") : t("generate");

  return (
    <header style={s.header}>
      <div style={s.text}>
        <h1 style={s.h1}>
          {t("titlePrefix")}{" "}
          <span className="mono" style={s.repo}>
            {repoName}
          </span>
        </h1>
        <p style={s.meta}>
          {coverage && <span>{coverage}</span>}
          {coverage && <span aria-hidden="true">·</span>}
          {generated ? (
            <time
              dateTime={generatedAt ?? undefined}
              title={format.dateTime(generated, { dateStyle: "medium", timeStyle: "medium" })}
            >
              {t("generated", { time: format.relativeTime(generated, now) })}
            </time>
          ) : (
            <span>{t("notGenerated")}</span>
          )}
        </p>
      </div>
      <div style={s.actions}>
        <Button kind="secondary" icon="Link" onClick={() => void shareLink()}>
          {t("shareLink")}
        </Button>
        <Button
          kind="primary"
          icon="Sparkles"
          onClick={onGenerate}
          loading={generating}
          disabled={!canGenerate || generating}
        >
          {actionLabel}
        </Button>
      </div>
    </header>
  );
}
