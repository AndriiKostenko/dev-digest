/* SkillContextTab — Markdown documents from the active repo attached to this skill (SPEC-01, SPEC-02).
   Every agent using the skill inherits them after its own documents. Changes save immediately;
   a failed save rolls back in the hook and the global mutation toast reports it. */
"use client";

import type { ReactNode } from "react";
import { useTranslations } from "next-intl";
import { ErrorState, Skeleton } from "@devdigest/ui";
import type { Skill } from "@devdigest/shared";
import { ContextAttachList } from "@/components/project-context/ContextAttachList";
import { ApiError } from "@/lib/api";
import { useContextDocuments, useSetSkillContext, useSkillContext } from "@/lib/hooks/project-context";
import { useActiveRepo } from "@/lib/repo-context";
import { s } from "./styles";

const SKELETON_ROWS = 3;
/** Heading of the prompt section the attached documents are sent under. */
const SECTION_HEADING = "## Project context";

/** The "Serializes as" preview: the section heading, then one line per attached path, in order. */
function serialized(paths: readonly string[]): string {
  return [SECTION_HEADING, ...paths].join("\n");
}

export function SkillContextTab({ skill }: { skill: Skill }) {
  const t = useTranslations("skills");
  const { repoId } = useActiveRepo();
  const docs = useContextDocuments(repoId);
  const attached = useSkillContext(skill.id);
  const setContext = useSetSkillContext(skill.id);

  const cloneNotReady = docs.error instanceof ApiError && docs.error.code === "clone_not_ready";
  const unavailable = !repoId || cloneNotReady;
  const loading = attached.isLoading || (!unavailable && docs.isLoading);
  const paths = attached.data?.paths ?? [];

  let body: ReactNode;
  if (loading) {
    body = (
      <div style={s.skeletons} aria-busy="true">
        {Array.from({ length: SKELETON_ROWS }).map((_, i) => (
          <Skeleton key={i} height={44} />
        ))}
      </div>
    );
  } else if (attached.isError) {
    body = <ErrorState body={t("context.loadError")} onRetry={() => void attached.refetch()} />;
  } else if (docs.isError && !cloneNotReady) {
    body = <ErrorState body={docs.error.message} onRetry={() => void docs.refetch()} />;
  } else {
    body = (
      <>
        <ContextAttachList
          repoId={repoId}
          docs={docs.data?.files ?? []}
          paths={paths}
          onChange={(next) => setContext.mutate({ paths: next, repo_id: repoId })}
          saving={setContext.isPending}
          unavailable={unavailable}
          variant="skill"
        />
        <div style={s.serialized}>
          <div style={s.serializedLabel}>{t("context.serializesAs")}</div>
          <pre className="mono" style={s.pre} data-testid="skill-context-serialized">
            {serialized(paths)}
          </pre>
          {paths.length === 0 && <p style={s.hint}>{t("context.serializesEmpty")}</p>}
        </div>
      </>
    );
  }

  return (
    <div data-testid="skill-context-tab">
      <h3 style={s.h3}>{t("context.title")}</h3>
      <p style={s.hint}>{t("context.inherit")}</p>
      {body}
    </div>
  );
}
