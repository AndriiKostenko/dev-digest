/* ReviewFocusCard — where to start reading the PR (SPEC-04): a heading with the item count
   and one `<file>:<line> — <reason>` row per item in API order (AC-17), or an empty text
   (AC-18). Each file opens on Files changed or links to GitHub (BriefFileRef). */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import type { ReviewFocusItem } from "@devdigest/shared";
import { Badge, Card, Icon } from "@devdigest/ui";
import { BriefFileRef } from "../BriefFileRef";
import { s } from "./styles";

interface ReviewFocusCardProps {
  items: ReviewFocusItem[];
  /** Paths of the PR's changed files. */
  changedFiles: ReadonlySet<string>;
  repoFullName: string | null;
  headSha: string;
  onOpenFile: (path: string) => void;
}

export function ReviewFocusCard({ items, changedFiles, repoFullName, headSha, onOpenFile }: ReviewFocusCardProps) {
  const t = useTranslations("brief.focus");
  return (
    <Card>
      <section aria-labelledby="brief-review-focus-title" style={s.card}>
        <div style={s.header}>
          <h3 id="brief-review-focus-title" style={s.title}>
            <Icon.Target size={15} style={s.titleIcon} />
            {t("title")}
          </h3>
          <Badge>{t("count", { count: items.length })}</Badge>
        </div>
        {items.length === 0 ? (
          <span style={s.empty}>{t("empty")}</span>
        ) : (
          <ol style={s.list}>
            {items.map((item, i) => (
              <li key={`${i}-${item.file}:${item.line}`} style={s.row}>
                <BriefFileRef
                  path={item.file}
                  line={item.line}
                  changedFiles={changedFiles}
                  repoFullName={repoFullName}
                  headSha={headSha}
                  onOpenFile={onOpenFile}
                />
                {` — ${item.reason}`}
              </li>
            ))}
          </ol>
        )}
      </section>
    </Card>
  );
}
