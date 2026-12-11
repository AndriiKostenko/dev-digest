/* SkillEditorModal — create a skill. Editing an existing skill happens in the /skills/[id]
   editor panel (SPEC-02), so this modal is create-only. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button, Modal } from "@devdigest/ui";
import type { Skill } from "@devdigest/shared";
import { useCreateSkill } from "@/lib/hooks/skills";
import { useToast } from "@/lib/toast";
import { SkillFormFields } from "@/components/skills/SkillFormFields";
import { EMPTY_DRAFT, cleanDraft, isDraftValid, type SkillDraft } from "@/components/skills/SkillFormFields/helpers";
import { MODAL_WIDTH } from "./constants";
import { s } from "./styles";

export function SkillEditorModal({
  onClose,
  onSaved,
}: {
  onClose: () => void;
  /** Called with the created skill after a successful create only. */
  onSaved?: (skill: Skill) => void;
}) {
  const t = useTranslations("skills");
  const toast = useToast();
  const create = useCreateSkill();
  const [draft, setDraft] = React.useState<SkillDraft>(EMPTY_DRAFT);
  const pending = create.isPending;

  const submit = async () => {
    try {
      const saved = await create.mutateAsync({ ...cleanDraft(draft), source: "manual" });
      toast.success(t("editor.created", { name: saved.name }));
      onSaved?.(saved);
      onClose();
    } catch {
      // Shown inline below (and by the global mutation error toast).
    }
  };

  return (
    <Modal
      width={MODAL_WIDTH}
      title={t("editor.createTitle")}
      subtitle={t("editor.subtitle")}
      onClose={onClose}
      footer={
        <div style={s.footer}>
          {create.error && (
            <span role="alert" style={s.error}>
              {create.error.message}
            </span>
          )}
          <Button kind="ghost" onClick={onClose}>
            {t("editor.cancel")}
          </Button>
          <Button kind="primary" icon="Check" onClick={submit} disabled={pending || !isDraftValid(draft)}>
            {pending ? t("editor.saving") : t("editor.create")}
          </Button>
        </div>
      }
    >
      <div style={s.body} data-testid="skill-editor">
        <SkillFormFields value={draft} onChange={setDraft} bodyHint={t("editor.bodyHintCreate")} />
      </div>
    </Modal>
  );
}
