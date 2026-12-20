import { describe, it, expect, afterEach, vi } from "vitest";
import { screen, cleanup, fireEvent, within } from "@testing-library/react";
import { caseResult, evalCase, renderWithIntl, runDetail } from "../../test-fixtures";
import { CaseList } from "./CaseList";

afterEach(cleanup);

const CASES = [
  evalCase({
    id: "c1",
    name: "sql-concat",
    expectations: [
      { kind: "must_find", file: "src/db.ts", start_line: 2 },
      { kind: "must_not_flag", file: "src/db.ts", start_line: 9 },
    ],
  }),
  evalCase({ id: "c2", name: "stripe-key-leak" }),
  evalCase({ id: "c3", name: "clean-refactor", expectations: [] }),
  evalCase({ id: "c4", name: "ssrf-webhook" }),
  evalCase({ id: "c5", name: "new-case" }),
];

const LAST_RUN = runDetail({
  id: "r1",
  results: [
    caseResult({ case_id: "c1", pass: true }),
    caseResult({
      case_id: "c2",
      pass: false,
      expectations: [{ expectation: { kind: "must_find", file: "src/config.ts", start_line: 12 }, outcome: "missed" }],
      findings: [],
    }),
    caseResult({ case_id: "c3", pass: true }),
    caseResult({ case_id: "c4", status: "error", pass: null, error: "timeout" }),
  ],
});

const row = (name: string) => screen.getByText(name).closest("li")!;

describe("CaseList", () => {
  it("shows each case's expectation summary and its outcome in the latest finished run (AC-44)", () => {
    renderWithIntl(<CaseList cases={CASES} lastRun={LAST_RUN} onEdit={vi.fn()} onDelete={vi.fn()} />);
    expect(row("sql-concat")).toHaveTextContent("passed");
    expect(row("sql-concat")).toHaveTextContent("1 must_find · 1 must_not_flag");
    expect(row("stripe-key-leak")).toHaveTextContent("failed: expected 1, got 0");
    expect(row("clean-refactor")).toHaveTextContent("expect clean");
    expect(row("ssrf-webhook")).toHaveTextContent("error");
    expect(row("new-case")).toHaveTextContent("not in last run");
  });

  it("says never run without a finished run, and shows the empty state without cases", () => {
    renderWithIntl(<CaseList cases={CASES.slice(0, 1)} lastRun={null} onEdit={vi.fn()} onDelete={vi.fn()} />);
    expect(row("sql-concat")).toHaveTextContent("never run");
    cleanup();
    renderWithIntl(<CaseList cases={[]} lastRun={null} onEdit={vi.fn()} onDelete={vi.fn()} />);
    expect(screen.getByText(/No eval cases yet/)).toBeInTheDocument();
  });

  it("edits a case, and deletes it only after the dialog is confirmed (AC-13, AC-16)", () => {
    const onEdit = vi.fn();
    const onDelete = vi.fn();
    renderWithIntl(<CaseList cases={CASES} lastRun={LAST_RUN} onEdit={onEdit} onDelete={onDelete} />);

    fireEvent.click(screen.getByRole("button", { name: "Edit stripe-key-leak" }));
    expect(onEdit).toHaveBeenCalledWith(CASES[1]);

    fireEvent.click(screen.getByRole("button", { name: "Delete stripe-key-leak" }));
    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveTextContent('Delete "stripe-key-leak"? Past runs keep their copy of it.');
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(onDelete).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Delete stripe-key-leak" }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Delete" }));
    expect(onDelete.mock.calls).toEqual([["c2"]]);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});
