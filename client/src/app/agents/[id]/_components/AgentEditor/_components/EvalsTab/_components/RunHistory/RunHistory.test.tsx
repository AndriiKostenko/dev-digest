import { describe, it, expect, afterEach, vi } from "vitest";
import { screen, cleanup, fireEvent } from "@testing-library/react";
import { metrics, renderWithIntl, runSummary } from "../../test-fixtures";
import { RunHistory } from "./RunHistory";

afterEach(cleanup);

const RUNS = [
  runSummary({ id: "r9", agent_version: 9, status: "running", metrics: null, cost_usd: null, progress: { done: 3, total: 8 } }),
  runSummary({ id: "r8", agent_version: 8, status: "failed", metrics: null, error: "missing key" }),
  runSummary({
    id: "r7",
    agent_version: 7,
    status: "partial",
    cost_usd: 0.23,
    cost_complete: false,
    metrics: metrics({ recall: null, cases_passed: 5, cases_total: 8 }),
  }),
  runSummary({ id: "r6", agent_version: 6, model: "gpt-4o", dataset_version: 2, prompt_sha256: "fedcba9876543210" }),
];

const rowOf = (version: number) => screen.getByRole("checkbox", { name: `Select run v${version}` }).closest("tr")!;
const compare = () => screen.getByRole("button", { name: "Compare" });

describe("RunHistory", () => {
  it("lists runs with config, metrics and cost, a running run on top with its progress (AC-42, AC-46, AC-47, AC-27)", () => {
    renderWithIntl(<RunHistory runs={[...RUNS.slice(1), RUNS[0]!]} onOpen={vi.fn()} onCompare={vi.fn()} />);
    const rows = screen.getAllByRole("row").slice(1);
    expect(rows[0]).toBe(rowOf(9));
    expect(rowOf(9)).toHaveTextContent("Running 3/8");
    expect(rowOf(6)).toHaveTextContent("gpt-4o");
    expect(rowOf(6)).toHaveTextContent("fedcba98");
    expect(rowOf(6)).not.toHaveTextContent("fedcba987");
    expect(rowOf(6)).toHaveTextContent("v2");
    expect(rowOf(6)).toHaveTextContent("$0.230");
    expect(rowOf(7)).toHaveTextContent("≥$0.230");
    expect(rowOf(7)).toHaveTextContent("—");
    expect(rowOf(7)).toHaveTextContent("5/8");
    expect(rowOf(7)).toHaveTextContent("partial");
    expect(rowOf(8)).toHaveTextContent("failed");
  });

  it("selects only finished runs and enables Compare at exactly two, older run first (AC-48)", () => {
    const onCompare = vi.fn();
    renderWithIntl(<RunHistory runs={RUNS} onOpen={vi.fn()} onCompare={onCompare} />);
    expect(screen.getByRole("checkbox", { name: "Select run v9" })).toBeDisabled();
    expect(screen.getByRole("checkbox", { name: "Select run v8" })).toBeDisabled();
    expect(compare()).toBeDisabled();

    fireEvent.click(screen.getByRole("checkbox", { name: "Select run v7" }));
    expect(compare()).toBeDisabled();
    fireEvent.click(screen.getByRole("checkbox", { name: "Select run v6" }));
    expect(compare()).toBeEnabled();
    fireEvent.click(compare());
    expect(onCompare).toHaveBeenCalledWith("r6", "r7");

    fireEvent.click(screen.getByRole("checkbox", { name: "Select run v6" }));
    expect(compare()).toBeDisabled();
  });

  it("opens a run and shows the empty state without runs", () => {
    const onOpen = vi.fn();
    renderWithIntl(<RunHistory runs={RUNS} onOpen={onOpen} onCompare={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Open run v7" }));
    expect(onOpen).toHaveBeenCalledWith("r7");
    cleanup();
    renderWithIntl(<RunHistory runs={[]} onOpen={onOpen} onCompare={vi.fn()} />);
    expect(screen.getByText("No runs yet.")).toBeInTheDocument();
  });
});
