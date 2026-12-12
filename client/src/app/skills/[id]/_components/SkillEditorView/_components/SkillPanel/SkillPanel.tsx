/* SkillPanel — the right side of /skills/[id] (SPEC-02): the skill's name and version badge, then the
   Config and Context tabs. A skeleton replaces header and tabs while the skill loads. Config is keyed
   by the skill id, so switching skills starts a fresh draft. */
"use client";

import { useTranslations } from "next-intl";
import { Badge, Icon, Skeleton, Tabs } from "@devdigest/ui";
import type { Skill } from "@devdigest/shared";
import { SKILL_TABS, type SkillTab } from "@/app/skills/[id]/_components/SkillEditorView/constants";
import { SkillConfigTab } from "./_components/SkillConfigTab";
import { SkillContextTab } from "./_components/SkillContextTab";
import { s } from "./styles";

export function SkillPanel({
  skill,
  loading,
  tab,
  onTab,
  onDirtyChange,
}: {
  skill: Skill | undefined;
  loading: boolean;
  tab: SkillTab;
  onTab: (tab: SkillTab) => void;
  onDirtyChange: (dirty: boolean) => void;
}) {
  const t = useTranslations("skills");

  if (loading || !skill) {
    return (
      <div style={s.skeleton} aria-busy="true" data-testid="skill-panel-skeleton">
        <Skeleton height={24} width={240} />
        <Skeleton height={200} />
      </div>
    );
  }

  const tabs = SKILL_TABS.map((key) => ({ key, label: t(`editor.tabs.${key}`) }));

  return (
    <div style={s.wrap} data-testid="skill-panel">
      <div style={s.header}>
        <Icon.Sparkles size={18} style={s.icon} />
        <h1 style={s.name} title={skill.name}>
          {skill.name}
        </h1>
        <Badge mono>{t("preview.version", { version: skill.version })}</Badge>
      </div>
      <div style={s.tabsBar}>
        <Tabs tabs={tabs} value={tab} onChange={(key) => onTab(key as SkillTab)} pad="0 24px" />
      </div>
      <div style={s.body}>
        {tab === "context" ? (
          <SkillContextTab skill={skill} />
        ) : (
          <SkillConfigTab key={skill.id} skill={skill} onDirtyChange={onDirtyChange} />
        )}
      </div>
    </div>
  );
}
