"use client";

import React from "react";
import { useTranslations } from "next-intl";
import type { PrFile } from "@devdigest/shared";
import { SectionLabel } from "@devdigest/ui";
import { usePrBrief } from "@/lib/hooks/brief";
import { BlastRadiusCard } from "./_components/BlastRadiusCard";
import { BriefSummaryCard } from "./_components/BriefSummaryCard";
import { IntentCard } from "./_components/IntentCard";
import { ReviewFocusCard } from "./_components/ReviewFocusCard";
import { RiskAreas } from "./_components/RiskAreas";
import { s } from "./styles";

interface OverviewTabProps {
  prId: string | null;
  prBody: string | null | undefined;
  repoFullName: string | null;
  headSha: string;
  /** The PR's changed files: brief refs to these open on Files changed. */
  files: PrFile[];
  /** Opens a changed file on Files changed (AC-20). */
  onOpenFile: (path: string) => void;
}

/* Layout (SPEC-04 design 1): "PR brief" label → summary card → Intent (with Risk areas inside) |
   Blast radius → Review focus → Description. Intent and Blast keep their own queries (AC-3). */
export function OverviewTab({ prId, prBody, repoFullName, headSha, files, onOpenFile }: OverviewTabProps) {
  const t = useTranslations("brief");
  const tBlast = useTranslations("blast");
  const brief = usePrBrief(prId).data?.brief ?? null;
  const changedFiles = React.useMemo(() => new Set(files.map((f) => f.path)), [files]);
  const refProps = { changedFiles, repoFullName, headSha, onOpenFile };

  return (
    <>
      {prId && (
        <>
          <section>
            <SectionLabel icon="Sparkles">{t("intent.sectionLabel")}</SectionLabel>
            <BriefSummaryCard prId={prId} />
          </section>
          <div style={s.briefGrid}>
            <section style={s.gridCell}>
              <SectionLabel icon="Target">{t("block.intent")}</SectionLabel>
              <IntentCard prId={prId} footer={brief && <RiskAreas risks={brief.risks} {...refProps} />} />
            </section>
            <section style={s.gridCell}>
              <SectionLabel icon="Workflow">{tBlast("sectionLabel")}</SectionLabel>
              <BlastRadiusCard prId={prId} repoFullName={repoFullName} headSha={headSha} />
            </section>
          </div>
          {brief && <ReviewFocusCard items={brief.review_focus} {...refProps} />}
        </>
      )}
      {prBody && (
        <section>
          <SectionLabel icon="MessageSquare">Description</SectionLabel>
          <div style={s.descriptionBox}>{prBody}</div>
        </section>
      )}
    </>
  );
}
