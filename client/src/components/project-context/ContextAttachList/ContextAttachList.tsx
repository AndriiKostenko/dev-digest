/* ContextAttachList — the attach list shared by the agent and skill Context tabs (SPEC-01).
   Presentational: it gets the repo's documents and the ordered attached paths, and reports every
   change as the full new ordered list through `onChange`. While documents are unavailable (no
   finished clone) it shows the saved paths read-only and never calls `onChange`. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Icon } from "@devdigest/ui";
import type { SpecFile } from "@devdigest/shared";
import { DocPreview } from "@/components/project-context/DocPreview";
import { AttachRow } from "./_components/AttachRow";
import { attachedTokens, buildRows, filterRows, moveBy, moveTo, toggle } from "./helpers";
import { s } from "./styles";

export interface ContextAttachListProps {
  /** Active repo; documents and previews come from its clone. */
  repoId: string | null;
  docs: SpecFile[];
  /** Attached paths in attachment order. */
  paths: string[];
  onChange: (paths: string[]) => void;
  saving: boolean;
  /** No finished clone (or no repo): show the saved paths read-only. */
  unavailable: boolean;
  /** `agent` shows "<n> of <m> attached" and the token total; `skill` shows "<n> attached". */
  variant: "agent" | "skill";
}

export function ContextAttachList({ repoId, docs, paths, onChange, saving, unavailable, variant }: ContextAttachListProps) {
  const t = useTranslations("context");
  const [filter, setFilter] = React.useState("");
  const [previewPath, setPreviewPath] = React.useState<string | null>(null);
  const [dragPath, setDragPath] = React.useState<string | null>(null);
  const [overPath, setOverPath] = React.useState<string | null>(null);
  const [announce, setAnnounce] = React.useState("");

  const save = (next: string[]) => {
    if (unavailable || next.join("\n") === paths.join("\n")) return;
    onChange(next);
  };

  const move = (path: string, delta: -1 | 1) => {
    const to = paths.indexOf(path) + delta;
    if (to < 0 || to >= paths.length) return;
    save(moveBy(paths, path, delta));
    setAnnounce(t("attach.moved", { path, position: to + 1 }));
  };

  const endDrag = () => {
    setDragPath(null);
    setOverPath(null);
  };

  const dndFor = (path: string) => ({
    dragging: dragPath === path,
    over: overPath === path && dragPath !== path,
    onDragStart: (e: React.DragEvent) => {
      e.dataTransfer.effectAllowed = "move";
      e.dataTransfer.setData("text/plain", path);
      setDragPath(path);
    },
    onDragOver: (e: React.DragEvent) => {
      if (!dragPath) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = "move";
      if (overPath !== path) setOverPath(path);
    },
    onDrop: (e: React.DragEvent) => {
      e.preventDefault();
      const from = dragPath ?? e.dataTransfer.getData("text/plain");
      if (from && from !== path) save(moveTo(paths, from, path));
      endDrag();
    },
    onDragEnd: endDrag,
  });

  const counts =
    variant === "agent" ? (
      <>
        <span className="tnum" style={s.counter} data-testid="context-attach-count">
          {t("attach.countOf", { attached: paths.length, total: docs.length })}
        </span>
        <span className="tnum" style={s.counter} data-testid="context-attach-tokens">
          {t("attach.tokens", { count: attachedTokens(docs, paths) })}
        </span>
      </>
    ) : (
      <span className="tnum" style={s.counter} data-testid="context-attach-count">
        {t("attach.count", { count: paths.length })}
      </span>
    );

  if (unavailable) {
    return (
      <div data-testid="context-attach-unavailable">
        <div style={s.toolbar}>
          <span className="tnum" style={s.counter}>
            {t("attach.count", { count: paths.length })}
          </span>
        </div>
        <p role="status" style={s.note}>
          {t("attach.unavailable")}
        </p>
        {paths.length > 0 && (
          <ol style={s.savedList} aria-label={t("attach.attachedPaths")}>
            {paths.map((p) => (
              <li key={p} className="mono" style={s.savedItem}>
                {p}
              </li>
            ))}
          </ol>
        )}
      </div>
    );
  }

  const allRows = buildRows(docs, paths);
  const rows = filterRows(allRows, filter);

  return (
    <div data-testid="context-attach-list">
      <div style={s.toolbar}>
        {counts}
        {saving && (
          <span role="status" style={s.saving}>
            {t("attach.saving")}
          </span>
        )}
        <div style={s.filter}>
          <Icon.Search size={13} style={s.filterIcon} />
          <input
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder={t("attach.filterPlaceholder")}
            aria-label={t("attach.filterPlaceholder")}
            style={s.filterInput}
          />
        </div>
      </div>

      {allRows.length === 0 && <div style={s.empty}>{t("attach.empty")}</div>}
      {allRows.length > 0 && rows.length === 0 && <div style={s.empty}>{t("attach.noMatch")}</div>}
      {rows.length > 0 && (
        <ul style={s.list} aria-label={t("attach.listLabel")}>
          {rows.map((row) => (
            <React.Fragment key={row.path}>
              <AttachRow
                row={row}
                variant={variant}
                onToggle={() => save(toggle(paths, row.path))}
                onMove={(delta) => move(row.path, delta)}
                dnd={dndFor(row.path)}
                previewOpen={previewPath === row.path}
                onPreview={() => setPreviewPath((cur) => (cur === row.path ? null : row.path))}
              />
              {previewPath === row.path && repoId && row.doc && (
                <li style={s.preview}>
                  <DocPreview repoId={repoId} path={row.path} tooLarge={row.doc.too_large} />
                </li>
              )}
            </React.Fragment>
          ))}
        </ul>
      )}
      <div aria-live="polite" style={s.srOnly}>
        {announce}
      </div>
    </div>
  );
}
