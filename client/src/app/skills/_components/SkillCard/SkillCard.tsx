/* SkillCard — one skill card: name, type, description, global enabled switch and delete, like
   AgentCard. Used by the Skills grid (/skills) and the editor's skill list (/skills/[id]); both open
   the /skills/[id] editor. A click (or Enter/Space) calls `onOpen`. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Badge, Icon, Toggle } from "@devdigest/ui";
import type { Skill } from "@devdigest/shared";
import { skillTypeColor } from "@/lib/skill-type";
import { sourceBadgeColor } from "@/app/skills/helpers";
import { s } from "./styles";

export function SkillCard({
  skill,
  active,
  onOpen,
  onToggle,
  onDelete,
  deleting = false,
}: {
  skill: Skill;
  active?: boolean;
  onOpen?: () => void;
  onToggle?: (enabled: boolean) => void;
  /** Shows the trash button; the caller confirms and deletes (useConfirmDeleteSkill). */
  onDelete?: () => void;
  deleting?: boolean;
}) {
  const t = useTranslations("skills");
  const color = skillTypeColor(skill.type);
  const sourceColor = sourceBadgeColor(skill.source);
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.target !== e.currentTarget) return;
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      onOpen?.();
    }
  };
  return (
    <div
      role="button"
      tabIndex={0}
      aria-pressed={active}
      data-testid="skill-card"
      data-skill-name={skill.name}
      onClick={onOpen}
      onKeyDown={onKeyDown}
      style={s.card(!!active, skill.enabled)}
    >
      <div style={s.headerRow}>
        <div style={s.iconBox}>
          <Icon.Sparkles size={14} />
        </div>
        <span className="mono" style={s.name} title={skill.name}>
          {skill.name}
        </span>
        {onToggle && (
          <div onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
            <Toggle
              on={skill.enabled}
              onChange={onToggle}
              size={14}
              label={t("card.enabledToggle", { name: skill.name })}
            />
          </div>
        )}
        {onDelete && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onDelete();
            }}
            onKeyDown={(e) => e.stopPropagation()}
            disabled={deleting}
            title={t("card.delete", { name: skill.name })}
            aria-label={t("card.delete", { name: skill.name })}
            style={s.deleteButton(deleting)}
          >
            <Icon.Trash size={14} style={deleting ? s.spin : undefined} />
          </button>
        )}
      </div>
      <div style={s.description}>{skill.description || t("card.noDescription")}</div>
      <div style={s.metaRow}>
        <Badge color={color}>{t(`listItem.type.${skill.type}`)}</Badge>
        {sourceColor && <Badge color={sourceColor}>{t(`listItem.source.${skill.source}`)}</Badge>}
        <span className="mono" style={s.meta}>
          {t("preview.version", { version: skill.version })}
        </span>
        {skill.agent_count != null && (
          <span style={s.meta}>{t("card.agentCount", { count: skill.agent_count })}</span>
        )}
      </div>
    </div>
  );
}
