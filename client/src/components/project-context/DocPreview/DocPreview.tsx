/* DocPreview — renders one project-context document (repo Markdown, untrusted) with the
   design-system Markdown primitive. Shared by the Project Context page and the editors'
   Context tabs. Too-large documents are never fetched. */
"use client";

import { useTranslations } from "next-intl";
import { ErrorState, Markdown, Skeleton } from "@devdigest/ui";
import { useContextDocument } from "@/lib/hooks/project-context";
import { s } from "./styles";

const SKELETON_LINES = 6;

export interface DocPreviewProps {
  repoId: string;
  path: string;
  tooLarge?: boolean;
}

export function DocPreview({ repoId, path, tooLarge = false }: DocPreviewProps) {
  const t = useTranslations("context");
  const doc = useContextDocument(repoId, tooLarge ? null : path);

  if (tooLarge) return <p style={s.note}>{t("preview.tooLarge")}</p>;
  if (doc.isLoading) {
    return (
      <div style={s.skeleton} aria-busy="true">
        {Array.from({ length: SKELETON_LINES }).map((_, i) => (
          <Skeleton key={i} height={14} />
        ))}
      </div>
    );
  }
  if (doc.isError) {
    return <ErrorState title={t("preview.loadError")} body={doc.error?.message} onRetry={() => void doc.refetch()} />;
  }
  return (
    <div style={s.body} data-testid="doc-preview">
      <Markdown>{doc.data?.content}</Markdown>
    </div>
  );
}
