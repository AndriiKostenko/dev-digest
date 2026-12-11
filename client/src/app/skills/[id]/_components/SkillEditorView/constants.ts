/** The editor panel's tabs, in display order. `?tab=` must be one of these keys. */
export const SKILL_TABS = ["config", "context"] as const;

export type SkillTab = (typeof SKILL_TABS)[number];

export const DEFAULT_SKILL_TAB: SkillTab = "config";

/** Skeleton cards shown in the left list while the skills load. */
export const LIST_SKELETON_ROWS = 4;
