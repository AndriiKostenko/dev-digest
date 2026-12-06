"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { SectionLabel } from "@devdigest/ui";
import { BlastRadiusCard } from "./_components/BlastRadiusCard";
import { IntentCard } from "./_components/IntentCard";
import { s } from "./styles";

interface OverviewTabProps {
  prId: string | null;
  prBody: string | null | undefined;
  repoFullName: string | null;
  headSha: string;
}

export function OverviewTab({ prId, prBody, repoFullName, headSha }: OverviewTabProps) {
  const t = useTranslations("brief.intent");
  const tBlast = useTranslations("blast");
  return (
    <>
      {prId && (
        <div style={s.briefGrid}>
          <section style={s.gridCell}>
            <SectionLabel icon="Sparkles">{t("sectionLabel")}</SectionLabel>
            <IntentCard prId={prId} />
          </section>
          <section style={s.gridCell}>
            <SectionLabel icon="Workflow">{tBlast("sectionLabel")}</SectionLabel>
            <BlastRadiusCard prId={prId} repoFullName={repoFullName} headSha={headSha} />
          </section>
        </div>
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
