/* /repos/:repoId/onboarding — Onboarding Tour (SPEC-03). Shows the stored tour (or the live
   deterministic skeleton) for the repository: header with coverage and Generate, honest status
   banners, an "On this page" anchor list and five collapsible section cards. While the clone is
   missing or in progress a status card replaces the sections. */
"use client";

import { useParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { ErrorState, Skeleton } from "@devdigest/ui";
import { AppShell } from "@/components/app-shell";
import { RepoNotFound } from "@/components/repo-not-found";
import { useGenerateOnboarding, useOnboarding, useResyncOnboarding } from "@/lib/hooks/onboarding";
import { useActiveRepo, useRepoNotFound } from "@/lib/repo-context";
import { ArchitectureSection } from "./_components/ArchitectureSection";
import { CloneStatusCard } from "./_components/CloneStatusCard";
import { CriticalPathsSection } from "./_components/CriticalPathsSection";
import { FirstTasksSection } from "./_components/FirstTasksSection";
import { OnThisPage } from "./_components/OnThisPage";
import { ReadingPathSection } from "./_components/ReadingPathSection";
import { RunStepsSection } from "./_components/RunStepsSection";
import { SectionCard } from "./_components/SectionCard";
import { StatusBanner } from "./_components/StatusBanner";
import { TourHeader } from "./_components/TourHeader";
import { SECTION_ICONS, SECTION_IDS, SECTION_KEYS, SKELETON_CARDS, sectionId } from "./constants";
import { coverageMessage, isStale, reasonMessages, tourPaths, tourToShow } from "./helpers";
import { s } from "./styles";
import { useActiveSection } from "./useActiveSection";

export function OnboardingTourView() {
  const t = useTranslations("onboarding");
  const { repoId } = useParams<{ repoId: string }>();
  const { activeRepo } = useActiveRepo();
  const repoNotFound = useRepoNotFound(repoId);
  const query = useOnboarding(repoId);
  const generate = useGenerateOnboarding(repoId);
  const resync = useResyncOnboarding(repoId);

  const state = query.data;
  const cloneReady = state?.clone === "ready";
  const { activeId, select: selectSection } = useActiveSection(SECTION_IDS, cloneReady);

  const fullName = activeRepo?.full_name ?? t("header.repoFallback");
  const crumb = [{ label: fullName, mono: true, href: `/repos/${repoId}/pulls` }, { label: t("title") }];

  if (repoNotFound) {
    return (
      <AppShell crumb={crumb}>
        <RepoNotFound />
      </AppShell>
    );
  }

  const tour = state ? tourToShow(state, generate.error) : null;
  const runGenerate = () => generate.mutate();
  const generateError = generate.error?.message ?? null;
  const coverage = tour ? coverageMessage(tour.coverage) : null;
  const reasons = tour ? reasonMessages(tour).map((m) => t(m.key, m.values)) : [];

  return (
    <AppShell crumb={crumb}>
      <div style={s.page}>
        <TourHeader
          repoName={activeRepo?.name ?? fullName}
          coverage={coverage ? t(coverage.key, coverage.values) : null}
          generatedAt={tour?.generated_at ?? null}
          stored={state?.stored ?? false}
          generating={generate.isPending}
          canGenerate={cloneReady}
          onGenerate={runGenerate}
        />

        {query.isLoading && (
          <div style={s.skeletons} aria-busy="true" data-testid="onboarding-loading">
            {Array.from({ length: SKELETON_CARDS }).map((_, i) => (
              <Skeleton key={i} height={96} />
            ))}
          </div>
        )}
        {query.isError && (
          <ErrorState title={t("loadError")} body={query.error?.message} onRetry={() => void query.refetch()} />
        )}

        {state && state.clone !== "ready" && (
          <CloneStatusCard kind={state.clone} onResync={resync.resync} resyncing={resync.isPending} />
        )}

        {state && tour && cloneReady && (
          <>
            <StatusBanner
              status={tour.status}
              reasons={reasons}
              errorMessage={generateError}
              dropped={tour.dropped_items}
              stale={
                isStale(state) ? { onRegenerate: runGenerate, disabled: generate.isPending } : null
              }
            />
            <div style={s.columns}>
              <OnThisPage
                entries={SECTION_KEYS.map((key) => ({ id: sectionId(key), label: t(`sections.${key}`) }))}
                activeId={activeId}
                onSelect={selectSection}
              />
              <div style={s.cards}>
                <SectionCard
                  id={sectionId("architecture")}
                  icon={SECTION_ICONS.architecture}
                  title={t("sections.architecture")}
                >
                  <ArchitectureSection architecture={tour.sections.architecture} knownPaths={tourPaths(tour)} />
                </SectionCard>
                <SectionCard
                  id={sectionId("critical_paths")}
                  icon={SECTION_ICONS.critical_paths}
                  title={t("sections.critical_paths")}
                >
                  <CriticalPathsSection
                    paths={tour.sections.critical_paths}
                    repoFullName={activeRepo?.full_name ?? null}
                    commit={tour.indexed_commit}
                  />
                </SectionCard>
                <SectionCard id={sectionId("run_steps")} icon={SECTION_ICONS.run_steps} title={t("sections.run_steps")}>
                  <RunStepsSection steps={tour.sections.run_steps} />
                </SectionCard>
                <SectionCard
                  id={sectionId("reading_path")}
                  icon={SECTION_ICONS.reading_path}
                  title={t("sections.reading_path")}
                  note={t("reading.note")}
                >
                  <ReadingPathSection steps={tour.sections.reading_path} indexReasons={reasons} />
                </SectionCard>
                <SectionCard
                  id={sectionId("first_tasks")}
                  icon={SECTION_ICONS.first_tasks}
                  title={t("sections.first_tasks")}
                >
                  <FirstTasksSection
                    tasks={tour.sections.first_tasks}
                    skeleton={tour.status === "skeleton"}
                    generating={generate.isPending}
                    onGenerate={runGenerate}
                  />
                </SectionCard>
              </div>
            </div>
          </>
        )}
      </div>
    </AppShell>
  );
}
