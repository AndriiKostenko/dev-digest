/* CriticalPathsSection — up to 8 highest-ranked files, each with a file icon, the mono path, the
   model's reason or "Imported by N indexed files" (AC-50…AC-52), and "Open" on GitHub at the
   tour's indexed commit in a new tab (AC-53). */
"use client";

import { useTranslations } from "next-intl";
import type { OnboardingRankedPath } from "@devdigest/shared";
import { Icon } from "@devdigest/ui";
import { githubBlobUrl } from "@/lib/github-urls";
import { s } from "./styles";

export interface CriticalPathsSectionProps {
  paths: readonly OnboardingRankedPath[];
  /** `owner/name`; null while the repo list is loading (no "Open" then). */
  repoFullName: string | null;
  /** The commit the tour was built from; null → no "Open". */
  commit: string | null;
}

export function CriticalPathsSection({ paths, repoFullName, commit }: CriticalPathsSectionProps) {
  const t = useTranslations("onboarding.paths");
  if (paths.length === 0) return <p style={s.muted}>{t("empty")}</p>;

  return (
    <ul style={s.list}>
      {paths.map((p) => (
        <li key={p.path} style={s.row}>
          <Icon.File size={15} aria-hidden="true" style={s.icon} />
          <div style={s.text}>
            <div className="mono" style={s.path}>
              {p.path}
            </div>
            <div style={s.reason}>{p.reason ?? t("importedBy", { count: p.importers })}</div>
          </div>
          {repoFullName && commit && (
            <a
              href={githubBlobUrl(repoFullName, commit, p.path)}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={t("openLabel", { path: p.path })}
              style={s.open}
            >
              <Icon.ExternalLink size={13} aria-hidden="true" />
              {t("open")}
            </a>
          )}
        </li>
      ))}
    </ul>
  );
}
