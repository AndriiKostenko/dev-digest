import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { EvalCase, EvalCaseDraft } from "@devdigest/shared";
import evalMessages from "../../../../messages/en/eval.json";
import { mockFetch } from "@/test/fetch-mock";
import { EvalCaseEditor, type EvalCaseEditorProps } from "./EvalCaseEditor";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const DIFF = "diff --git a/src/db.ts b/src/db.ts\n--- a/src/db.ts\n+++ b/src/db.ts\n@@ -1,2 +1,3 @@\n a\n+query(`SELECT ${id}`)\n c";

function makeDraft(over: Partial<EvalCaseDraft> = {}): EvalCaseDraft {
  return {
    agent_id: "a1",
    agent_name: "Security Reviewer",
    case: {
      name: "sql-concat",
      input_diff: DIFF,
      input_meta: { pr_title: "Add query", pr_body: "Body" },
      expectations: [{ kind: "must_not_flag", file: "src/db.ts", start_line: 2, end_line: 2 }],
      source_finding_id: "f1",
    },
    requires_confirmation: true,
    warnings: [],
    existing_case_id: null,
    ...over,
  };
}

const CASE: EvalCase = {
  id: "c1",
  agent_id: "a1",
  name: "sql-concat",
  input_diff: DIFF,
  input_meta: null,
  expectations: [{ kind: "must_find", file: "src/db.ts", start_line: 2 }],
  notes: null,
  source_finding_id: null,
  source: "manual",
  created_at: "2026-12-20T10:00:00.000Z",
  updated_at: "2026-12-20T10:00:00.000Z",
};

function renderEditor(props: Partial<EvalCaseEditorProps> = {}) {
  const onClose = vi.fn();
  const onSaved = vi.fn();
  const onOpenExisting = vi.fn();
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <NextIntlClientProvider locale="en" timeZone="UTC" messages={{ eval: evalMessages }}>
        <EvalCaseEditor
          agentId="a1"
          agentName="Security Reviewer"
          onClose={onClose}
          onSaved={onSaved}
          onOpenExisting={onOpenExisting}
          {...props}
        />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
  return { onClose, onSaved, onOpenExisting };
}

const saveButton = () => screen.getByRole("button", { name: "Save" });
const jsonEditor = () => screen.getByLabelText("Expected output");

describe("EvalCaseEditor", () => {
  it("AC-10/AC-12/AC-13: a new case needs a name, adds a finding skeleton, and is created with one call", async () => {
    const { writes } = mockFetch({
      "POST /agents/a1/eval-cases": (body) => ({ status: 201, body: { ...CASE, ...(body as object), id: "c9" } }),
    });
    const { onClose, onSaved } = renderEditor();

    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(screen.getByText("New eval case")).toBeInTheDocument();
    expect(screen.getByText(/Security Reviewer · simulate a PR/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Diff" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "PR meta" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Cancel" })).toBeInTheDocument();
    expect(saveButton()).toBeDisabled();

    fireEvent.change(screen.getByLabelText(/^Name/), { target: { value: "sql-concat" } });
    const diff = screen.getByRole("textbox", { name: "Diff" });
    expect(diff.tagName).toBe("TEXTAREA"); // plain text, never rendered markup
    fireEvent.change(diff, { target: { value: DIFF } });
    expect(saveButton()).toBeEnabled(); // an empty list is an expect-clean case

    fireEvent.click(screen.getByRole("button", { name: "Finding skeleton" }));
    expect(JSON.parse((jsonEditor() as HTMLTextAreaElement).value)).toEqual([
      { kind: "must_find", file: "src/db.ts", start_line: 1 },
    ]);

    fireEvent.click(screen.getByRole("button", { name: "PR meta" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Title" }), { target: { value: "Add query" } });

    fireEvent.click(saveButton());
    fireEvent.click(saveButton());
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(writes()).toEqual([
      {
        method: "POST",
        path: "/agents/a1/eval-cases",
        body: {
          name: "sql-concat",
          input_diff: DIFF,
          input_meta: { pr_title: "Add query" },
          expectations: [{ kind: "must_find", file: "src/db.ts", start_line: 1 }],
          notes: null,
          source_finding_id: null,
        },
      },
    ]);
    expect(onSaved).toHaveBeenCalledWith(expect.objectContaining({ id: "c9" }));
  });

  it("AC-11: shows invalid JSON or the first failing field path and keeps Save disabled", () => {
    mockFetch({});
    renderEditor({ evalCase: CASE });
    expect(screen.getByText("valid JSON")).toBeInTheDocument();
    expect(saveButton()).toBeEnabled();

    fireEvent.change(jsonEditor(), { target: { value: "[{" } });
    expect(screen.getByText("invalid JSON")).toBeInTheDocument();
    expect(jsonEditor()).toHaveAttribute("aria-invalid", "true");
    expect(saveButton()).toBeDisabled();

    fireEvent.change(jsonEditor(), { target: { value: '[{"kind":"must_find","file":"src/db.ts","start_line":0}]' } });
    expect(screen.getByText("invalid field: expectations[0].start_line")).toBeInTheDocument();
    expect(saveButton()).toBeDisabled();
  });

  it("AC-5/AC-3: a dismissed-finding draft is prefilled and Save stays disabled until the box is ticked", async () => {
    const { writes } = mockFetch({
      "POST /agents/a1/eval-cases": (body) => ({ status: 201, body: { ...CASE, ...(body as object) } }),
    });
    const { onClose } = renderEditor({ draft: makeDraft() });

    expect(screen.getByLabelText(/^Name/)).toHaveValue("sql-concat");
    expect(screen.getByRole("textbox", { name: "Diff" })).toHaveValue(DIFF);
    expect(saveButton()).toBeDisabled();

    const box = screen.getByRole("checkbox");
    expect(screen.getByText("I confirm the agent must not flag this location")).toBeInTheDocument();
    fireEvent.click(box);
    expect(box).toHaveAttribute("aria-checked", "true");
    expect(saveButton()).toBeEnabled();

    fireEvent.click(saveButton());
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(writes()).toHaveLength(1);
    expect(writes()[0]!.body).toMatchObject({
      input_meta: { pr_title: "Add query", pr_body: "Body" },
      expectations: [{ kind: "must_not_flag", file: "src/db.ts", start_line: 2, end_line: 2 }],
      source_finding_id: "f1",
    });
  });

  it("AC-8/AC-9: shows the range warning, and offers Open existing case instead of Save", () => {
    mockFetch({});
    const { onOpenExisting } = renderEditor({
      draft: makeDraft({ requires_confirmation: false, warnings: ["range_outside_diff"], existing_case_id: "c1" }),
    });
    expect(
      screen.getByText(
        "The finding's lines are not in this diff (the PR may have changed since the review). Adjust the diff or the range.",
      ),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Save" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Open existing case" }));
    expect(onOpenExisting).toHaveBeenCalledWith("c1");
  });

  it("AC-13: editing a case sends one update and closes; a failed save keeps the editor open", async () => {
    let status = 422;
    const { writes } = mockFetch({
      "PUT /eval-cases/c1": (body) =>
        status === 200
          ? { body: { ...CASE, ...(body as object) } }
          : { status, body: { error: { code: "validation", message: "expectations[0] is outside the diff" } } },
    });
    const { onClose } = renderEditor({ evalCase: CASE });
    expect(screen.getByText("Eval case · sql-concat")).toBeInTheDocument();

    fireEvent.click(saveButton());
    await waitFor(() => expect(saveButton()).toBeEnabled());
    expect(onClose).not.toHaveBeenCalled();

    status = 200;
    fireEvent.click(saveButton());
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(writes().map((w) => `${w.method} ${w.path}`)).toEqual(["PUT /eval-cases/c1", "PUT /eval-cases/c1"]);
  });

  it("closes on Escape and keeps Tab focus inside the dialog", () => {
    mockFetch({});
    const { onClose } = renderEditor({ evalCase: CASE });
    const name = screen.getByLabelText(/^Name/);
    expect(name).toHaveFocus();

    const close = screen.getByRole("button", { name: "Close" }); // first focusable (header)
    const save = saveButton(); // last focusable (footer)
    save.focus();
    fireEvent.keyDown(save, { key: "Tab" });
    expect(close).toHaveFocus();
    fireEvent.keyDown(close, { key: "Tab", shiftKey: true });
    expect(save).toHaveFocus();

    fireEvent.keyDown(name, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("returns focus to the button that opened it when it closes", () => {
    mockFetch({});
    const opener = document.createElement("button");
    opener.textContent = "Open editor";
    document.body.appendChild(opener);
    opener.focus();

    renderEditor({ evalCase: CASE });
    expect(screen.getByLabelText(/^Name/)).toHaveFocus();

    cleanup(); // the parent unmounts the editor on close
    expect(opener).toHaveFocus();
    opener.remove();
  });
});
