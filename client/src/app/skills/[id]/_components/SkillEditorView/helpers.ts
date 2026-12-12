import { DEFAULT_SKILL_TAB, SKILL_TABS, type SkillTab } from "./constants";

/** Reads `?tab=`: only the known tab keys pass; anything else opens Config. */
export function parseTab(raw: string | null): SkillTab {
  return SKILL_TABS.find((key) => key === raw) ?? DEFAULT_SKILL_TAB;
}

/** The editor URL for one skill with the given tab open. */
export function skillHref(id: string, tab: SkillTab): string {
  return `/skills/${encodeURIComponent(id)}?tab=${tab}`;
}
