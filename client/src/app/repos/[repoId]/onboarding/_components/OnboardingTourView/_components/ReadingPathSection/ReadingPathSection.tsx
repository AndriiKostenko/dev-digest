/* ReadingPathSection — up to 10 files in rank order, each with a numbered badge, the mono path and
   a one-line reason or "Imported by N indexed files" (AC-58, AC-60, AC-61). With no ranked files:
   "Reading path needs a JS/TS index" plus the index reason (AC-62). The "Ranked by import graph"
   note is shown by the section card (AC-37). */
"use client";

import { useTranslations } from "next-intl";
import type { OnboardingRankedPath } from "@devdigest/shared";
import { s } from "./styles";

export interface ReadingPathSectionProps {
  steps: readonly OnboardingRankedPath[];
  /** The tour's status reasons in words, shown when the path is empty. */
  indexReasons: readonly string[];
}

export function ReadingPathSection({ steps, indexReasons }: ReadingPathSectionProps) {
  const t = useTranslations("onboarding");

  if (steps.length === 0) {
    return (
      <div style={s.empty}>
        <p style={s.emptyTitle}>{t("reading.empty")}</p>
        {indexReasons.map((r) => (
          <p key={r} style={s.muted}>
            {r}
          </p>
        ))}
      </div>
    );
  }

  return (
    <ol style={s.list}>
      {steps.map((step, i) => (
        <li key={step.path} style={s.step}>
          <span style={s.badge} title={t("reading.stepLabel", { n: i + 1 })}>
            {i + 1}
          </span>
          <div style={s.text}>
            <div className="mono" style={s.path}>
              {step.path}
            </div>
            <div style={s.reason}>{step.reason ?? t("paths.importedBy", { count: step.importers })}</div>
          </div>
        </li>
      ))}
    </ol>
  );
}
