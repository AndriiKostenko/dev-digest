/* /repos/:repoId/context — Project Context (SPEC-01). Lists the Markdown documents found in the
   repo's default-branch clone and previews the selected one (`?path=`). View-only: documents are
   edited in the repo, and Resync pulls the clone again. */
"use client";

import { useParams, usePathname, useRouter, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { Button, EmptyState, ErrorState, Skeleton } from "@devdigest/ui";
import { AppShell } from "@/components/app-shell";
import { DocPreview } from "@/components/project-context/DocPreview";
import { RepoNotFound } from "@/components/repo-not-found";
import { useContextDocuments, useContextUsage } from "@/lib/hooks/project-context";
import { useActiveRepo, useRepoNotFound } from "@/lib/repo-context";
import { DocumentList } from "./_components/DocumentList";
import { globsLabel, pathSearch, pickSelected } from "./helpers";
import { s } from "./styles";
import { useResync } from "./useResync";

const SKELETON_ROWS = 6;

export function ProjectContextView() {
  const t = useTranslations("context");
  const { repoId } = useParams<{ repoId: string }>();
  const search = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const { activeRepo } = useActiveRepo();
  const repoNotFound = useRepoNotFound(repoId);
  const list = useContextDocuments(repoId);
  const resync = useResync(repoId, list.refetch);

  const files = list.data?.files ?? [];
  const selection = pickSelected(files, search.get("path"));
  const selected = selection?.kind === "doc" ? selection.file : null;
  const missingPath = selection?.kind === "missing" ? selection.path : null;
  const usage = useContextUsage(selected?.path);

  const repoName = activeRepo?.full_name ?? t("page.repoFallback");
  const crumb = [{ label: t("page.crumbWorkspace") }, { label: repoName, mono: true }, { label: t("title") }];

  if (repoNotFound) {
    return (
      <AppShell crumb={crumb}>
        <RepoNotFound />
      </AppShell>
    );
  }

  const select = (path: string) => router.replace(`${pathname}${pathSearch(path)}`, { scroll: false });
  const resyncing = resync.pending || list.isRefetching;

  return (
    <AppShell crumb={crumb}>
      <div style={s.page}>
        <div style={s.header}>
          <div style={s.headerText}>
            <h1 style={s.h1}>{t("title")}</h1>
            <p style={s.subtitle}>
              {list.data && files.length > 0 ? t("page.summary", { count: files.length }) : t("page.subtitle")}
            </p>
          </div>
          <Button kind="secondary" icon="RefreshCw" onClick={resync.start} loading={resyncing}>
            {resyncing ? t("page.resyncing") : t("page.resync")}
          </Button>
        </div>

        {resync.error && (
          <div role="alert" style={s.error}>
            <div style={s.errorTitle}>{t("page.resyncFailed")}</div>
            <div>{resync.error.message}</div>
          </div>
        )}

        {list.isLoading && (
          <div style={s.skeletons} aria-busy="true" data-testid="context-loading">
            {Array.from({ length: SKELETON_ROWS }).map((_, i) => (
              <Skeleton key={i} height={44} />
            ))}
          </div>
        )}
        {list.isError && (
          <ErrorState title={t("page.loadError")} body={list.error?.message} onRetry={() => void list.refetch()} />
        )}

        {list.data && files.length === 0 && (
          <EmptyState
            icon="FileText"
            title={t("page.empty.title")}
            body={t("page.empty.body", { globs: globsLabel(list.data.globs) })}
          />
        )}

        {list.data?.truncated && (
          <div role="status" style={s.banner}>
            {t("page.truncated", { count: files.length })}
          </div>
        )}

        {selection && (
          <div style={s.columns}>
            <DocumentList files={files} selectedPath={selected?.path ?? null} onSelect={select} />
            {selected ? (
              <section style={s.preview} aria-label={selected.path}>
                <div style={s.previewHeader}>
                  <span className="mono" style={s.previewPath}>
                    {selected.path}
                  </span>
                  {usage.data && (
                    <span style={s.usedBy} data-testid="context-used-by">
                      {t("page.usedBy", { count: usage.data.agents })}
                    </span>
                  )}
                </div>
                <DocPreview repoId={repoId} path={selected.path} tooLarge={selected.too_large} />
              </section>
            ) : (
              missingPath && (
                <section style={s.preview} aria-label={missingPath}>
                  <ErrorState title={t("preview.notFound")} body={t("preview.notFoundBody", { path: missingPath })} />
                </section>
              )
            )}
          </div>
        )}
      </div>
    </AppShell>
  );
}
