/* StatusBanner — honest status of the shown tour: generation error (AC-71), model unavailable
   (AC-24), partial with every reason in words (AC-36), skeleton, stale index (AC-68) and the count
   of model items dropped by grounding. Renders nothing for a fresh `complete` tour. */
"use client";

import { useTranslations } from "next-intl";
import type { OnboardingTourStatus } from "@devdigest/shared";
import { Button } from "@devdigest/ui";
import { s } from "./styles";

export interface StatusBannerProps {
  status: OnboardingTourStatus;
  /** Every status reason, already in words. */
  reasons: readonly string[];
  /** Message of the last failed generation, null when none failed. */
  errorMessage: string | null;
  dropped: number;
  /** Set when the stored tour was built from an older index commit. */
  stale: { onRegenerate: () => void; disabled: boolean } | null;
}

export function StatusBanner({ status, reasons, errorMessage, dropped, stale }: StatusBannerProps) {
  const t = useTranslations("onboarding.status");
  const reasonList =
    reasons.length > 0 ? (
      <ul style={s.reasons}>
        {reasons.map((r) => (
          <li key={r}>{r}</li>
        ))}
      </ul>
    ) : null;

  return (
    <>
      {status === "unavailable" ? (
        <div role="alert" style={s.error}>
          <div style={s.title}>{t("unavailable")}</div>
          {errorMessage && <div>{errorMessage}</div>}
          {reasonList}
        </div>
      ) : (
        errorMessage && (
          <div role="alert" style={s.error}>
            {t("generateFailed", { message: errorMessage })}
          </div>
        )
      )}

      {status === "partial" && (
        <div role="status" style={s.warn}>
          <div style={s.title}>{t("partialTitle")}</div>
          {reasonList}
        </div>
      )}

      {status === "skeleton" && (
        <div role="status" style={s.info}>
          <div>{t("skeleton")}</div>
          {reasonList}
        </div>
      )}

      {stale && (
        <div role="status" style={s.stale}>
          <span style={s.staleText}>{t("stale")}</span>
          <Button kind="secondary" size="sm" icon="RefreshCw" onClick={stale.onRegenerate} disabled={stale.disabled}>
            {t("staleAction")}
          </Button>
        </div>
      )}

      {dropped > 0 && <p style={s.dropped}>{t("dropped", { count: dropped })}</p>}
    </>
  );
}
