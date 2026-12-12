/* SkillConfigTab — the editor panel's Config tab (SPEC-02): the skill's name, description, type and
   body in the shared form fields, with Save. A changed body creates a new version. It reports
   whether the draft differs from the last saved values so the view can guard leaving it. The
   parent mounts it with `key={skill.id}`, so a new skill starts a fresh draft. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button } from "@devdigest/ui";
import type { Skill } from "@devdigest/shared";
import { useUpdateSkill } from "@/lib/hooks/skills";
import { useToast } from "@/lib/toast";
import { isImported } from "@/app/skills/helpers";
import { SkillFormFields } from "@/components/skills/SkillFormFields";
import { cleanDraft, isDraftValid, toDraft, type SkillDraft } from "@/components/skills/SkillFormFields/helpers";
import { s } from "./styles";

function sameDraft(a: SkillDraft, b: SkillDraft): boolean {
  return a.name === b.name && a.description === b.description && a.type === b.type && a.body === b.body;
}

export function SkillConfigTab({
  skill,
  onDirtyChange,
}: {
  skill: Skill;
  onDirtyChange: (dirty: boolean) => void;
}) {
  const t = useTranslations("skills");
  const toast = useToast();
  const update = useUpdateSkill();
  // The last saved values; the draft is dirty while it differs from them.
  const [baseline, setBaseline] = React.useState<SkillDraft>(() => toDraft(skill));
  const [draft, setDraft] = React.useState<SkillDraft>(baseline);
  // The latest draft, read after an awaited save: edits typed while the PUT is in flight must survive it.
  const draftRef = React.useRef(draft);
  // False once this tab unmounts (another skill opened): a late save must not report this tab's
  // dirty state to the view, which by then tracks a different skill's draft.
  const mountedRef = React.useRef(true);
  // The latest callback, read by the unmount cleanup below without re-running it on a new identity.
  const onDirtyChangeRef = React.useRef(onDirtyChange);
  React.useEffect(() => {
    onDirtyChangeRef.current = onDirtyChange;
  });
  React.useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      // The draft goes away with this tab (route id or ?tab= changed, also via Back/Forward), so the
      // view must not keep guarding it.
      onDirtyChangeRef.current(false);
    };
  }, []);
  const pending = update.isPending;

  const change = (next: SkillDraft) => {
    draftRef.current = next;
    setDraft(next);
    onDirtyChange(!sameDraft(next, baseline));
  };

  const submit = async () => {
    if (pending || !isDraftValid(draft)) return;
    const sent = draft;
    try {
      const saved = await update.mutateAsync({ id: skill.id, patch: cleanDraft(sent) });
      if (!mountedRef.current) {
        toast.success(t("editor.saved", { version: saved.version }));
        return;
      }
      const next = toDraft(saved);
      setBaseline(next);
      // Nothing typed during the save → show the saved values; otherwise keep the newer edits as dirty.
      const current = sameDraft(draftRef.current, sent) ? next : draftRef.current;
      draftRef.current = current;
      setDraft(current);
      onDirtyChange(!sameDraft(current, next));
      toast.success(t("editor.saved", { version: saved.version }));
    } catch {
      // Shown inline below (and by the global mutation error toast); the draft is kept.
    }
  };

  return (
    <div style={s.wrap} data-testid="skill-config">
      {isImported(skill.source) && (
        <div role="note" style={s.notice}>
          {t("editor.importedNotice")}
        </div>
      )}
      <SkillFormFields value={draft} onChange={change} bodyHint={t("editor.bodyHintEdit")} />
      <div style={s.footer}>
        {update.error && (
          <span role="alert" style={s.error}>
            {update.error.message}
          </span>
        )}
        <Button kind="primary" icon="Check" onClick={submit} disabled={pending || !isDraftValid(draft)}>
          {pending ? t("editor.saving") : t("editor.save")}
        </Button>
      </div>
    </div>
  );
}
