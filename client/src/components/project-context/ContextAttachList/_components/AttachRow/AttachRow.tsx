/* AttachRow — one document in a Context tab: drag handle (HTML5 DnD; Arrow Up/Down on the
   handle) for attached rows, checkbox, path, type badge, tokens or size, and Preview. An attached
   path missing from the repo shows "not found in this repo" and a Detach button instead. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Badge, Button, Checkbox, Icon } from "@devdigest/ui";
import { sizeKb, splitPath, type AttachRowData } from "../../helpers";
import { s } from "./styles";

export interface AttachRowDnd {
  dragging: boolean;
  over: boolean;
  onDragStart: (e: React.DragEvent) => void;
  onDragOver: (e: React.DragEvent) => void;
  onDrop: (e: React.DragEvent) => void;
  onDragEnd: () => void;
}

export interface AttachRowProps {
  row: AttachRowData;
  onToggle: () => void;
  onMove: (delta: -1 | 1) => void;
  dnd: AttachRowDnd;
  previewOpen: boolean;
  onPreview: () => void;
  /** `agent`: full path, `#n`, type badge and a labelled Preview button. `skill`: file name with
   *  its folder in muted text, no `#n` or type badge, and an icon-only eye button. */
  variant: "agent" | "skill";
}

export function AttachRow({ row, onToggle, onMove, dnd, previewOpen, onPreview, variant }: AttachRowProps) {
  const t = useTranslations("context");
  const { doc, attached, path } = row;
  const isSkill = variant === "skill";
  const { name, folder } = splitPath(path);
  const tooLarge = doc?.too_large ?? false;
  // A too-large document cannot be attached; one that is already attached can still be detached.
  const locked = tooLarge && !attached;

  const onHandleKey = (e: React.KeyboardEvent) => {
    if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
    e.preventDefault();
    onMove(e.key === "ArrowUp" ? -1 : 1);
  };

  const kb = sizeKb(doc?.size);
  const meta = !doc
    ? null
    : tooLarge
      ? kb != null
        ? t("attach.tooLarge", { kb })
        : t("attach.tooLargeUnknown")
      : doc.tokens != null
        ? t("attach.tokensShort", { count: doc.tokens })
        : null;

  return (
    <li
      data-testid="context-attach-row"
      data-path={path}
      data-attached={attached}
      draggable={attached}
      onDragStart={attached ? dnd.onDragStart : undefined}
      onDragOver={attached ? dnd.onDragOver : undefined}
      onDrop={attached ? dnd.onDrop : undefined}
      onDragEnd={dnd.onDragEnd}
      style={s.row({ attached, dragging: dnd.dragging, over: dnd.over })}
    >
      <div style={s.line}>
        {attached ? (
          <button type="button" aria-label={t("attach.dragHandle", { path })} onKeyDown={onHandleKey} style={s.handle}>
            <Icon.Menu size={14} />
          </button>
        ) : (
          <span style={s.handleSpacer} />
        )}
        {doc ? (
          <fieldset disabled={locked} style={s.fieldset}>
            <Checkbox
              checked={attached}
              onChange={locked ? undefined : onToggle}
              label={
                <span className="mono" style={s.path}>
                  {isSkill ? name : path}
                </span>
              }
            />
          </fieldset>
        ) : (
          <span className="mono" style={s.missingPath}>
            {path}
          </span>
        )}
        {isSkill && doc && folder && (
          <span className="mono" style={s.folder} title={folder}>
            {folder}
          </span>
        )}
        {!isSkill && row.position != null && (
          <span className="mono tnum" style={s.muted}>
            {t("attach.position", { position: row.position })}
          </span>
        )}
        {!isSkill && doc && <Badge>{t(`type.${doc.type}`)}</Badge>}
        {!doc && (
          <Badge color="var(--warn)" icon="AlertTriangle">
            {t("attach.notFound")}
          </Badge>
        )}
        <span style={s.spacer} />
        {meta && (
          <span className="tnum" style={s.muted}>
            {meta}
          </span>
        )}
        {doc && isSkill ? (
          <Button
            size="sm"
            kind="ghost"
            icon="Eye"
            active={previewOpen}
            aria-label={t("attach.previewLabel", { path })}
            aria-expanded={previewOpen}
            onClick={onPreview}
          />
        ) : doc ? (
          <Button
            size="sm"
            kind="ghost"
            icon="Eye"
            aria-label={t("attach.previewLabel", { path })}
            aria-expanded={previewOpen}
            onClick={onPreview}
          >
            {previewOpen ? t("attach.hidePreview") : t("attach.preview")}
          </Button>
        ) : (
          <Button size="sm" kind="ghost" icon="X" aria-label={t("attach.detachLabel", { path })} onClick={onToggle}>
            {t("attach.detach")}
          </Button>
        )}
      </div>
    </li>
  );
}
