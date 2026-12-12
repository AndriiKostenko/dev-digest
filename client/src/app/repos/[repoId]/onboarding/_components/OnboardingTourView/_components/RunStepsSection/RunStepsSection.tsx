/* RunStepsSection — numbered run steps, each a deterministic mono command (never model output)
   with an optional note. The copy button copies only the command and shows "Copied" (AC-54,
   AC-56, R2); with no steps: "No run scripts found in this repository" (AC-57). */
"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import type { OnboardingRunStep } from "@devdigest/shared";
import { Icon } from "@devdigest/ui";
import { useToast } from "@/lib/toast";
import { s } from "./styles";

/** How long a copy button reads "Copied" (ms). */
const COPIED_MS = 1_500;

export function RunStepsSection({ steps }: { steps: readonly OnboardingRunStep[] }) {
  const t = useTranslations("onboarding");
  const toast = useToast();
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  if (steps.length === 0) return <p style={s.muted}>{t("run.empty")}</p>;

  const copy = async (step: OnboardingRunStep) => {
    try {
      await navigator.clipboard.writeText(step.command);
    } catch {
      toast.error(t("header.copyFailed"));
      return;
    }
    setCopiedId(step.id);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopiedId(null), COPIED_MS);
  };

  return (
    <ol style={s.list}>
      {steps.map((step, i) => {
        const copied = copiedId === step.id;
        const CopyIcon = copied ? Icon.Check : Icon.Copy;
        return (
          <li key={step.id} style={s.step}>
            <span style={s.number} aria-hidden="true">
              {i + 1}
            </span>
            <div style={s.text}>
              <div style={s.commandRow}>
                <code className="mono" style={s.command}>
                  {step.command}
                </code>
                <button
                  type="button"
                  onClick={() => void copy(step)}
                  aria-label={copied ? t("run.copied") : t("run.copyLabel", { command: step.command })}
                  style={s.copy}
                >
                  <CopyIcon size={13} aria-hidden="true" />
                  {copied ? t("run.copied") : t("run.copy")}
                </button>
              </div>
              {step.note && <div style={s.note}>{step.note}</div>}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
