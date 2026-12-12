/* DocumentList — the repo's project-context documents: path, type badge and token count.
   Each row is a button, so Tab reaches it and Enter or Space selects it. */
"use client";

import { useTranslations } from "next-intl";
import { Badge } from "@devdigest/ui";
import type { SpecFile } from "@devdigest/shared";
import { s } from "./styles";

export interface DocumentListProps {
  files: SpecFile[];
  selectedPath: string | null;
  onSelect: (path: string) => void;
}

export function DocumentList({ files, selectedPath, onSelect }: DocumentListProps) {
  const t = useTranslations("context");
  return (
    <ul style={s.list} aria-label={t("list.label")}>
      {files.map((f) => {
        const selected = f.path === selectedPath;
        return (
          <li key={f.path}>
            <button
              type="button"
              style={selected ? { ...s.row, ...s.rowSelected } : s.row}
              aria-current={selected ? "true" : undefined}
              onClick={() => onSelect(f.path)}
            >
              <span className="mono" style={s.path}>
                {f.path}
              </span>
              <span style={s.meta}>
                <Badge>{t(`type.${f.type}`)}</Badge>
                <span style={s.tokens}>
                  {f.too_large || f.tokens == null ? t("list.tooLarge") : t("list.tokens", { count: f.tokens })}
                </span>
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
