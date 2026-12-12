/* Pure helpers for OnboardingTourView: which tour to show, freshness, and the words for each
   status reason. No React, no fetch. */
import type { OnboardingReason, OnboardingState, OnboardingTour } from "@devdigest/shared";

const TOUR_STATUSES: ReadonlySet<string> = new Set(["complete", "partial", "skeleton", "unavailable"]);

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

const isArray = Array.isArray;

/**
 * Structural check for a tour that arrived outside the typed GET response (the POST error's
 * `details.tour`, typed `unknown`). Checks every field the page reads, so a malformed payload is
 * ignored instead of crashing the render.
 */
export function isOnboardingTour(v: unknown): v is OnboardingTour {
  if (!isRecord(v)) return false;
  if (typeof v.status !== "string" || !TOUR_STATUSES.has(v.status)) return false;
  if (!isArray(v.reasons) || typeof v.dropped_items !== "number") return false;
  const { coverage, sections } = v;
  if (!isRecord(coverage) || typeof coverage.indexed_files !== "number") return false;
  if (!isRecord(sections) || !isRecord(sections.architecture)) return false;
  const arch = sections.architecture;
  if (!isRecord(arch.stack) || !isArray(arch.folders)) return false;
  const stack = arch.stack;
  if (!isArray(stack.languages) || !isArray(stack.frameworks) || !isArray(stack.services)) return false;
  return (
    isArray(sections.critical_paths) &&
    isArray(sections.run_steps) &&
    isArray(sections.reading_path) &&
    isArray(sections.first_tasks)
  );
}

/**
 * AC-24: a failed generation carries the deterministic skeleton (status `unavailable`) in
 * `ApiError.details.tour`. Returns it only when it is a well-formed `unavailable` tour.
 */
export function unavailableTourFrom(error: unknown): OnboardingTour | null {
  if (!isRecord(error) || !isRecord(error.details)) return null;
  const tour = error.details.tour;
  return isOnboardingTour(tour) && tour.status === "unavailable" ? tour : null;
}

/**
 * The tour to render. A stored tour always wins (AC-71: keep showing it after a failed
 * generation); with nothing stored, a failed generation's `unavailable` skeleton replaces the
 * live skeleton (AC-24).
 */
export function tourToShow(state: OnboardingState, generateError: unknown): OnboardingTour {
  if (state.stored) return state.tour;
  return unavailableTourFrom(generateError) ?? state.tour;
}

/** AC-68 + R11: stale only when a stored tour and the index both name a commit and they differ. */
export function isStale(state: OnboardingState): boolean {
  const tourSha = state.tour.indexed_commit;
  const indexSha = state.current_indexed_commit;
  return state.stored && !!tourSha && !!indexSha && tourSha !== indexSha;
}

/** A message key under the `onboarding` namespace plus its ICU values. */
export interface MessageRef {
  key: string;
  values?: Record<string, number>;
}

/** Words for one status reason (AC-36). `bounded` names the counts, as in "5,000 of 12,450". */
export function reasonMessage(reason: OnboardingReason, coverage: OnboardingTour["coverage"]): MessageRef {
  if (reason === "bounded") {
    const indexed = coverage.indexed_files;
    return coverage.js_ts_files == null
      ? { key: "reasons.boundedUnknownTotal", values: { indexed } }
      : { key: "reasons.bounded", values: { indexed, total: coverage.js_ts_files } };
  }
  return { key: `reasons.${reason}` };
}

/** Every reason of a tour, in words, in the order the API listed them. */
export function reasonMessages(tour: OnboardingTour): MessageRef[] {
  return tour.reasons.map((r) => reasonMessage(r, tour.coverage));
}

/**
 * Every repo path the tour itself names (folders, ranked files, first-task paths). The server has
 * already checked them against the index and the clone root, so the prose may show them as chips.
 */
export function tourPaths(tour: OnboardingTour): string[] {
  const { architecture, critical_paths, reading_path, first_tasks } = tour.sections;
  const paths = new Set<string>();
  for (const f of architecture.folders) paths.add(f.path);
  for (const p of critical_paths) paths.add(p.path);
  for (const p of reading_path) paths.add(p.path);
  for (const task of first_tasks) for (const p of task.paths) paths.add(p);
  return [...paths];
}

/** Subtitle "Indexed X of Y JS/TS source files" (AC-35); Y unknown → the shorter form. */
export function coverageMessage(coverage: OnboardingTour["coverage"]): MessageRef {
  return coverage.js_ts_files == null
    ? { key: "header.coverageUnknownTotal", values: { indexed: coverage.indexed_files } }
    : { key: "header.coverage", values: { indexed: coverage.indexed_files, total: coverage.js_ts_files } };
}
