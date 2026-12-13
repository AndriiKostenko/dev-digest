/* RiskAreas — the PR brief's risks (SPEC-04): one row per risk with a severity icon, the
   title and its first file ref (AC-15), or "No notable risks flagged." (AC-16). Rendered by
   the Overview tab inside the Intent card frame (AC-2). */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import type { Risk, RiskSeverity } from "@devdigest/shared";
import { Icon, type IconName } from "@devdigest/ui";
import { BriefFileRef } from "../BriefFileRef";
import { s } from "./styles";

/** Red for high, amber for medium, blue for low (AC-15). */
const SEVERITY_ICON: Record<RiskSeverity, { icon: IconName; color: string }> = {
  high: { icon: "AlertOctagon", color: "var(--crit)" },
  medium: { icon: "AlertTriangle", color: "var(--warn)" },
  low: { icon: "Info", color: "var(--sugg)" },
};

/** Trailing `:n` or `:n-m` of a risk file ref, if the server kept one. */
const REF_LINE_SUFFIX = /:(\d+)(?:-\d+)?$/;

/** Splits a risk file ref into its path and optional first line. */
function parseRef(ref: string): { path: string; line?: number } {
  const m = REF_LINE_SUFFIX.exec(ref);
  return m ? { path: ref.slice(0, m.index), line: Number(m[1]) } : { path: ref };
}

interface RiskAreasProps {
  risks: Risk[];
  /** Paths of the PR's changed files. */
  changedFiles: ReadonlySet<string>;
  repoFullName: string | null;
  headSha: string;
  onOpenFile: (path: string) => void;
}

export function RiskAreas({ risks, changedFiles, repoFullName, headSha, onOpenFile }: RiskAreasProps) {
  const t = useTranslations("brief");
  return (
    <section aria-label={t("risks.title")} style={s.section}>
      <h3 style={s.title}>{t("risks.title")}</h3>
      {risks.length === 0 ? (
        <span style={s.empty}>{t("noRisks")}</span>
      ) : (
        <ul style={s.list}>
          {risks.map((risk, i) => {
            const sev = SEVERITY_ICON[risk.severity];
            const SevIcon = Icon[sev.icon];
            const first = risk.file_refs[0];
            const ref = first ? parseRef(first) : null;
            return (
              <li key={`${i}-${risk.title}`} style={s.row}>
                <span role="img" aria-label={t(`risks.severity.${risk.severity}`)} style={{ ...s.icon, color: sev.color }}>
                  <SevIcon size={15} />
                </span>
                <div style={s.body}>
                  <span style={s.riskTitle}>{risk.title}</span>
                  {ref && (
                    <span>
                      <BriefFileRef
                        path={ref.path}
                        line={ref.line}
                        changedFiles={changedFiles}
                        repoFullName={repoFullName}
                        headSha={headSha}
                        onOpenFile={onOpenFile}
                      />
                    </span>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
