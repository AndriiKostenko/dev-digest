/* useConfirmDeleteSkill — the SkillCard trash action shared by /skills and /skills/[id]: ask for
   confirmation, delete the skill, toast the result, then call `onDeleted` (e.g. leave the deleted
   skill's editor). A failed delete is reported by the global mutation error toast. */
"use client";

import { useTranslations } from "next-intl";
import type { Skill } from "@devdigest/shared";
import { useDeleteSkill } from "@/lib/hooks/skills";
import { useToast } from "@/lib/toast";

export function useConfirmDeleteSkill(onDeleted?: (skill: Skill) => void) {
  const t = useTranslations("skills");
  const toast = useToast();
  const del = useDeleteSkill();

  const remove = (skill: Skill) => {
    if (!window.confirm(t("card.deleteConfirm", { name: skill.name }))) return;
    del.mutate(skill.id, {
      onSuccess: () => {
        toast.success(t("card.deleted", { name: skill.name }));
        onDeleted?.(skill);
      },
    });
  };

  /** Id of the skill being deleted, if any. */
  const deletingId = del.isPending ? del.variables : undefined;
  return { remove, deletingId };
}
