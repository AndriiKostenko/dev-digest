/* SkillEditorView — /skills/[id] (SPEC-02): the skills list on the left, the selected skill's editor
   panel on the right. The selection lives in the path and the tab in ?tab=. Leaving the Config tab
   (another tab or another skill) with unsaved edits asks for confirmation first. Like /agents/[id],
   the list cards carry the enabled switch and delete; deleting the open skill returns to /skills. */
"use client";

import React from "react";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { ErrorState, Skeleton } from "@devdigest/ui";
import { AppShell } from "@/components/app-shell";
import { SkillCard } from "@/app/skills/_components/SkillCard";
import { useConfirmDeleteSkill } from "@/app/skills/_components/SkillCard/useConfirmDeleteSkill";
import { ApiError } from "@/lib/api";
import { useSkill, useSkills, useUpdateSkill } from "@/lib/hooks/skills";
import { SkillPanel } from "./_components/SkillPanel";
import { LIST_SKELETON_ROWS, type SkillTab } from "./constants";
import { parseTab, skillHref } from "./helpers";
import { s } from "./styles";

export function SkillEditorView() {
  const t = useTranslations("skills");
  const { id } = useParams<{ id: string }>();
  const search = useSearchParams();
  const router = useRouter();
  const tab = parseTab(search.get("tab"));

  const skills = useSkills();
  const skill = useSkill(id);
  const update = useUpdateSkill();
  const { remove, deletingId } = useConfirmDeleteSkill((deleted) => {
    if (deleted.id === id) router.push("/skills");
  });
  // Whether the Config tab holds edits that differ from the saved skill.
  const [dirty, setDirty] = React.useState(false);

  /** Runs `go` unless the user keeps unsaved Config edits by cancelling the prompt. */
  const leaveConfig = (go: () => void) => {
    if (dirty && tab === "config") {
      if (!window.confirm(t("editor.discardConfirm"))) return;
      setDirty(false);
    }
    go();
  };
  const selectTab = (next: SkillTab) => {
    if (next === tab) return;
    leaveConfig(() => router.replace(skillHref(id, next)));
  };
  const selectSkill = (nextId: string) => {
    if (nextId === id) return;
    leaveConfig(() => router.push(skillHref(nextId, tab)));
  };

  const crumb = [
    { label: t("page.crumbLab") },
    { label: t("page.crumbSkills"), href: "/skills" },
    { label: skill.data?.name ?? t("detail.crumbSkill") },
  ];

  let list: React.ReactNode;
  if (skills.isLoading) {
    list = (
      <div style={s.skeletons} aria-busy="true" data-testid="skill-list-skeleton">
        {Array.from({ length: LIST_SKELETON_ROWS }).map((_, i) => (
          <Skeleton key={i} height={88} />
        ))}
      </div>
    );
  } else if (skills.isError) {
    list = <ErrorState body={t("page.loadError")} onRetry={() => void skills.refetch()} />;
  } else {
    list = (skills.data ?? []).map((sk) => (
      <SkillCard
        key={sk.id}
        skill={sk}
        active={sk.id === id}
        onOpen={() => selectSkill(sk.id)}
        onToggle={(enabled) => update.mutate({ id: sk.id, patch: { enabled } })}
        onDelete={() => remove(sk)}
        deleting={deletingId === sk.id}
      />
    ));
  }

  let panel: React.ReactNode;
  if (skill.error instanceof ApiError && skill.error.status === 404) {
    panel = (
      <ErrorState
        title={t("detail.notFound.title")}
        body={
          <>
            {t("detail.notFound.body")}{" "}
            <Link href="/skills" style={s.link}>
              {t("detail.back")}
            </Link>
          </>
        }
      />
    );
  } else if (skill.isError) {
    panel = (
      <ErrorState title={t("detail.loadError")} body={skill.error.message} onRetry={() => void skill.refetch()} />
    );
  } else {
    panel = (
      <SkillPanel skill={skill.data} loading={skill.isLoading} tab={tab} onTab={selectTab} onDirtyChange={setDirty} />
    );
  }

  return (
    <AppShell crumb={crumb}>
      <div style={s.split}>
        <aside style={s.aside}>
          <div style={s.asideHeader}>
            <h2 style={s.asideTitle}>{t("page.heading")}</h2>
          </div>
          <div style={s.list}>{list}</div>
        </aside>
        <div style={s.main}>{panel}</div>
      </div>
    </AppShell>
  );
}
