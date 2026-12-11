/* ContextTab — Markdown documents from the active repo attached to this agent, in prompt order
   (SPEC-01). Changes save immediately with the active repo id; a failed save rolls back in the
   hook and the global mutation toast reports it. */
"use client";

import type { ReactNode } from "react";
import { useTranslations } from "next-intl";
import { ErrorState, Skeleton } from "@devdigest/ui";
import type { Agent } from "@devdigest/shared";
import { ContextAttachList } from "@/components/project-context/ContextAttachList";
import { ApiError } from "@/lib/api";
import { useAgentContext, useContextDocuments, useSetAgentContext } from "@/lib/hooks/project-context";
import { useActiveRepo } from "@/lib/repo-context";
import { s } from "./styles";

const SKELETON_ROWS = 3;

export function ContextTab({ agent }: { agent: Agent }) {
  const t = useTranslations("agents");
  const { repoId } = useActiveRepo();
  const docs = useContextDocuments(repoId);
  const attached = useAgentContext(agent.id);
  const setContext = useSetAgentContext(agent.id);

  const cloneNotReady = docs.error instanceof ApiError && docs.error.code === "clone_not_ready";
  const unavailable = !repoId || cloneNotReady;
  const loading = attached.isLoading || (!unavailable && docs.isLoading);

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
      <ContextAttachList
        repoId={repoId}
        docs={docs.data?.files ?? []}
        paths={attached.data?.paths ?? []}
        onChange={(paths) => setContext.mutate({ paths, repo_id: repoId })}
        saving={setContext.isPending}
        unavailable={unavailable}
        variant="agent"
      />
    );
  }

  return (
    <div style={s.wrap} data-testid="context-tab">
      <h2 style={s.h2}>{t("context.title")}</h2>
      <p style={s.hint}>{t("context.hint")}</p>
      {body}
    </div>
  );
}
