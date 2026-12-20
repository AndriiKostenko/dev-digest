/* EvalCaseEditor — modal to create or edit an agent's eval case (SPEC-05, design 06). Shared by
   the PR page ("Turn into eval case", prefilled from a server draft) and the agent's Evals tab
   (new / edit). Diff and texts are untrusted: they are shown as plain text in textareas only. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button, Checkbox, Modal, Tabs, TextInput } from "@devdigest/ui";
import type { EvalCase, EvalCaseDraft } from "@devdigest/shared";
import { useCreateEvalCase, useUpdateEvalCase } from "@/lib/hooks/evals";
import {
  appendSkeleton,
  formatExpectations,
  isFormValid,
  parseExpectations,
  toCaseInput,
  toForm,
  type CaseForm,
  type ParseResult,
} from "./helpers";
import { s } from "./styles";

const MODAL_WIDTH = 1080;
const FOCUSABLE = 'button:not([disabled]), input, textarea, select, a[href], [tabindex]:not([tabindex="-1"])';

type InputTab = "diff" | "meta";

export interface EvalCaseEditorProps {
  agentId: string;
  agentName: string;
  /** Prefill from a judged finding (AC-3); ignored when `evalCase` is set. */
  draft?: EvalCaseDraft;
  /** The case to edit; without it the editor creates a new case. */
  evalCase?: EvalCase;
  onClose: () => void;
  onSaved?: (saved: EvalCase) => void;
  /** "Open existing case" when the draft's finding already has a case (AC-9). */
  onOpenExisting?: (caseId: string) => void;
}

/** Keep Tab focus inside the dialog and close on Escape (WCAG: modal focus trap). */
function useDialogKeys(onClose: () => void) {
  const ref = React.useRef<HTMLDivElement>(null);
  // Capture the opener during the first render: by the time effects run, `autoFocus` on the name
  // input has already moved focus into the dialog.
  const [opener] = React.useState(() =>
    typeof document === "undefined" ? null : (document.activeElement as HTMLElement | null),
  );
  React.useEffect(() => {
    const node = ref.current;
    return () => {
      // StrictMode re-runs effects while the dialog stays mounted; restore focus only on real unmount.
      if (node?.isConnected) return;
      opener?.focus?.();
    };
  }, [opener]);
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") {
      e.stopPropagation();
      onClose();
      return;
    }
    if (e.key !== "Tab" || !ref.current) return;
    const items = Array.from(ref.current.querySelectorAll<HTMLElement>(FOCUSABLE));
    if (items.length === 0) return;
    const first = items[0]!;
    const last = items[items.length - 1]!;
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  };
  return { ref, onKeyDown };
}

function JsonStatus({ result, id }: { result: ParseResult; id: string }) {
  const t = useTranslations("eval.caseEditor");
  if (result.ok) return <span id={id} style={s.valid}>{t("validJson")}</span>;
  const text =
    result.error === "invalid_json"
      ? t("invalidJson")
      : result.error === "too_many"
        ? t("tooManyExpectations", { max: result.max })
        : t("invalidField", { path: result.path });
  return (
    <span id={id} role="status" style={s.invalid}>
      {text}
    </span>
  );
}

export function EvalCaseEditor({
  agentId,
  agentName,
  draft,
  evalCase,
  onClose,
  onSaved,
  onOpenExisting,
}: EvalCaseEditorProps) {
  const t = useTranslations("eval.caseEditor");
  const ids = React.useId();
  const seed = evalCase ?? draft?.case;
  const [form, setForm] = React.useState<CaseForm>(() => toForm(seed));
  const [jsonText, setJsonText] = React.useState(() => formatExpectations(seed?.expectations ?? []));
  const [tab, setTab] = React.useState<InputTab>("diff");
  const [confirmed, setConfirmed] = React.useState(false);
  const dialog = useDialogKeys(onClose);
  const create = useCreateEvalCase(agentId);
  const update = useUpdateEvalCase(agentId);
  const submitting = React.useRef(false);

  const parsed = parseExpectations(jsonText);
  const needsConfirm = !evalCase && !!draft?.requires_confirmation;
  const existingCaseId = evalCase ? null : (draft?.existing_case_id ?? null);
  const outsideDiff = !evalCase && !!draft?.warnings.includes("range_outside_diff");
  const pending = create.isPending || update.isPending;
  const canSave = parsed.ok && isFormValid(form) && (!needsConfirm || confirmed) && !pending;

  const set = (patch: Partial<CaseForm>) => setForm((f) => ({ ...f, ...patch }));

  const save = () => {
    if (!canSave || !parsed.ok || submitting.current) return;
    submitting.current = true;
    const input = toCaseInput(form, parsed.value, seed);
    const done = {
      onSuccess: (saved: EvalCase) => {
        onSaved?.(saved);
        onClose();
      },
      // The global MutationCache toasts the error; the editor stays open with the user's input.
      onSettled: () => {
        submitting.current = false;
      },
    };
    if (evalCase) update.mutate({ id: evalCase.id, input }, done);
    else create.mutate(input, done);
  };

  const addSkeleton = () => {
    const next = appendSkeleton(jsonText, form.diff);
    if (next !== null) setJsonText(next);
  };

  const nameId = `${ids}-name`;
  const diffId = `${ids}-diff`;
  const bodyId = `${ids}-body`;
  const jsonId = `${ids}-json`;
  const jsonStatusId = `${ids}-json-status`;
  const jsonHintId = `${ids}-json-hint`;

  const footer = (
    <div style={s.footer}>
      {needsConfirm && !existingCaseId && (
        <div style={s.confirm}>
          <Checkbox
            checked={confirmed}
            onChange={(v) => setConfirmed(v)}
            label={t("confirmMustNotFlag")}
          />
        </div>
      )}
      <Button kind="ghost" onClick={onClose}>
        {t("cancel")}
      </Button>
      {existingCaseId ? (
        <Button kind="primary" icon="ExternalLink" onClick={() => onOpenExisting?.(existingCaseId)}>
          {t("openExisting")}
        </Button>
      ) : (
        <Button kind="primary" icon="Check" onClick={save} disabled={!canSave}>
          {pending ? t("saving") : t("save")}
        </Button>
      )}
    </div>
  );

  return (
    <div ref={dialog.ref} onKeyDown={dialog.onKeyDown}>
      <Modal
        width={MODAL_WIDTH}
        title={evalCase ? t("caseTitle", { name: evalCase.name }) : t("newCase")}
        subtitle={t("subtitle", { agent: agentName })}
        onClose={onClose}
        footer={footer}
      >
        <div style={s.grid}>
          <div style={s.left}>
            <div style={s.field}>
              <label htmlFor={nameId} style={s.label}>
                {t("nameLabel")}
                <span aria-hidden style={s.required}>
                  *
                </span>
              </label>
              <TextInput
                id={nameId}
                value={form.name}
                onChange={(name) => set({ name })}
                placeholder={t("namePlaceholder")}
                required
                aria-required
                autoFocus
                mono
              />
            </div>
            <span style={s.label}>{t("inputLabel")}</span>
            <Tabs
              pad="0"
              value={tab}
              onChange={(k) => setTab(k as InputTab)}
              tabs={[
                { key: "diff", label: t("tabs.diff") },
                { key: "meta", label: t("tabs.prMeta") },
              ]}
            />
            <div style={s.tabBody}>
              {tab === "diff" ? (
                <textarea
                  id={diffId}
                  aria-label={t("diffLabel")}
                  className="mono"
                  spellCheck={false}
                  wrap="off"
                  value={form.diff}
                  placeholder={t("diffPlaceholder")}
                  onChange={(e) => set({ diff: e.target.value })}
                  style={s.diff}
                />
              ) : (
                <>
                  <TextInput
                    aria-label={t("titleLabel")}
                    value={form.prTitle}
                    onChange={(prTitle) => set({ prTitle })}
                    placeholder={t("titlePlaceholder")}
                  />
                  <label htmlFor={bodyId} style={s.label}>
                    {t("bodyLabel")}
                  </label>
                  <textarea
                    id={bodyId}
                    value={form.prBody}
                    placeholder={t("bodyPlaceholder")}
                    onChange={(e) => set({ prBody: e.target.value })}
                    style={s.body}
                  />
                </>
              )}
            </div>
          </div>

          <div style={s.right}>
            {outsideDiff && <div style={s.warning}>{t("rangeOutsideDiff")}</div>}
            {existingCaseId && <div style={s.notice}>{t("existingCase")}</div>}
            <div style={s.expectedHeader}>
              <label htmlFor={jsonId} style={s.label}>
                {t("expectedOutput")}
              </label>
              <JsonStatus result={parsed} id={jsonStatusId} />
              <span style={s.skeleton}>
                <Button kind="secondary" size="sm" icon="Plus" onClick={addSkeleton}>
                  {t("findingSkeleton")}
                </Button>
              </span>
            </div>
            <textarea
              id={jsonId}
              className="mono"
              spellCheck={false}
              value={jsonText}
              onChange={(e) => setJsonText(e.target.value)}
              aria-invalid={!parsed.ok}
              aria-describedby={`${jsonStatusId} ${jsonHintId}`}
              style={s.json}
            />
            <div id={jsonHintId} style={s.hint}>
              {t("expectedHint")}
            </div>
          </div>
        </div>
      </Modal>
    </div>
  );
}
