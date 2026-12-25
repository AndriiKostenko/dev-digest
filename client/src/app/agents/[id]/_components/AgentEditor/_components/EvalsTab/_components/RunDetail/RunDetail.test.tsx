import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { mockFetch } from "@/test/fetch-mock";
import { MESSAGES, caseResult, runDetail } from "../../test-fixtures";
import { RunDetail } from "./RunDetail";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const DETAIL = runDetail({
  id: "r7",
  agent_version: 7,
  results: [
    caseResult({
      case_id: "c1",
      case_name: "sql-concat",
      pass: false,
      expectations: [
        { expectation: { kind: "must_find", file: "src/db.ts", start_line: 2, end_line: 4 }, outcome: "matched" },
        { expectation: { kind: "must_not_flag", file: "src/db.ts", start_line: 9 }, outcome: "violated" },
      ],
      findings: [
        { file: "src/db.ts", start_line: 3, end_line: 3, severity: "CRITICAL", category: "security", title: "SQL injection", class: "true_positive" },
        { file: "src/db.ts", start_line: 9, end_line: 9, severity: "WARNING", category: "bug", title: "<img src=x onerror=alert(1)>", class: "must_not_flag_hit" },
      ],
      dropped: [{ file: "src/other.ts", start_line: 40, end_line: 41, title: "Phantom issue", reason: "lines not in the diff" }],
    }),
    caseResult({ case_id: null, case_name: "deleted-case", status: "error", pass: null, error: "deadline exceeded" }),
  ],
});

function setup() {
  const api = mockFetch({ "GET /eval-runs/r7": () => ({ body: DETAIL }) });
  const onClose = vi.fn();
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <NextIntlClientProvider locale="en" timeZone="UTC" messages={MESSAGES}>
        <RunDetail runId="r7" onClose={onClose} />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
  return { api, onClose };
}

describe("RunDetail", () => {
  it("shows each case's expectation outcomes, classified findings and dropped citations as plain text (AC-45)", async () => {
    const { onClose } = setup();
    const sql = await screen.findByRole("region", { name: "sql-concat" });
    expect(screen.getByText(/^Run v7 · /)).toBeInTheDocument();
    expect(within(sql).getByText("failed")).toBeInTheDocument();
    expect(within(sql).getByText("must_find src/db.ts:2-4 — matched")).toBeInTheDocument();
    expect(within(sql).getByText("must_not_flag src/db.ts:9 — violated")).toBeInTheDocument();
    expect(within(sql).getByText("src/db.ts:3 · CRITICAL · SQL injection — true positive")).toBeInTheDocument();
    expect(
      within(sql).getByText("src/db.ts:9 · WARNING · <img src=x onerror=alert(1)> — must_not_flag hit"),
    ).toBeInTheDocument();
    expect(sql.querySelector("img")).toBeNull();
    expect(within(sql).getByText("src/other.ts:40-41 · Phantom issue — lines not in the diff")).toBeInTheDocument();

    const deleted = screen.getByRole("region", { name: "deleted-case" });
    expect(within(deleted).getByText("Error: deadline exceeded")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(onClose).toHaveBeenCalled();
  });
});
