/** Constants for OnboardingTourView. */
import type { IconName } from "@devdigest/ui";

/** The five tour sections, in "On this page" order (AC-7). Keys match `sections.*` in onboarding.json. */
export const SECTION_KEYS = ["architecture", "critical_paths", "run_steps", "reading_path", "first_tasks"] as const;
export type SectionKey = (typeof SECTION_KEYS)[number];

/** DOM id of a section card, the target of its "On this page" entry. */
export function sectionId(key: SectionKey): string {
  return `onboarding-${key.replace(/_/g, "-")}`;
}

/** Ids in page order, built once so effects keyed on them stay stable. */
export const SECTION_IDS: readonly string[] = SECTION_KEYS.map(sectionId);

export const SECTION_ICONS: Record<SectionKey, IconName> = {
  architecture: "Layers",
  critical_paths: "Target",
  run_steps: "Play",
  reading_path: "ListChecks",
  first_tasks: "Wrench",
};

/** Skeleton rows shown while the tour state loads. */
export const SKELETON_CARDS = 4;
