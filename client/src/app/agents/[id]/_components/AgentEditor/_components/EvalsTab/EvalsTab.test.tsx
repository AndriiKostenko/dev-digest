import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { MutationCache, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { Agent, EvalCase, EvalRunSummary } from "@devdigest/shared";
import { mockFetch, type RouteResult } from "@/test/fetch-mock";
import { ToastProvider, notify } from "@/lib/toast";
import { MESSAGES, caseResult, evalCase, metrics, runDetail, runSummary } from "./test-fixtures";
import { EvalsTab } from "./EvalsTab";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const AGENT: Agent = {
  id: "a1",
  name: "Security Reviewer",
  description: "",
  provider: "openai",
  model: "gpt-4.1",
  system_prompt: "Review.",
  output_schema: null,
  strategy: "single-pass",
  ci_fail_on: "critical",
  repo_intel: true,
  enabled: true,
  version: 7,
};

const CASES: EvalCase[] = [evalCase({ id: "c1", name: "sql-concat" }), evalCase({ id: "c2", name: "stripe-key-leak" })];

const FINISHED = runSummary({ id: "r7", agent_version: 7, metrics: metrics({ cases_passed: 1, cases_total: 2 }) });

function setup(opts: { runs?: EvalRunSummary[]; start?: () => RouteResult; cases?: EvalCase[] } = {}) {
  let runs = opts.runs ?? [FINISHED];
  const api = mockFetch({
    "GET /agents/a1/eval-cases": () => ({ body: opts.cases ?? CASES }),
    "GET /agents/a1/eval-runs": () => ({ body: runs }),
    "GET /eval-runs/r7": () => ({
      body: runDetail({ id: "r7", results: [caseResult({ case_id: "c1", pass: true })] }),
    }),
    "POST /agents/a1/eval-runs": () => {
      if (opts.start) return opts.start();
      const run = runSummary({ id: "r8", agent_version: 7, status: "running", metrics: null, progress: { done: 0, total: 2 } });
      runs = [run, ...runs];
      return { status: 202, body: run };
    },
  });
  // Mirrors lib/providers.tsx: every failed mutation raises an error toast.
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    mutationCache: new MutationCache({ onError: (err) => notify.error(err.message) }),
  });
  render(
    <QueryClientProvider client={qc}>
      <NextIntlClientProvider locale="en" timeZone="UTC" messages={MESSAGES}>
        <ToastProvider>
          <EvalsTab agent={AGENT} />
        </ToastProvider>
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
  return api;
}

const runButton = () => screen.getByRole("button", { name: "Run evals" });

describe("EvalsTab", () => {
  it("shows metrics, cases with last-run outcomes and the history", async () => {
    setup();
    expect(await screen.findByText("sql-concat")).toBeInTheDocument();
    const metricsSection = screen.getByRole("region", { name: "Eval metrics" });
    expect(await within(metricsSection).findByText("1/2")).toBeInTheDocument();
    await waitFor(() => expect(screen.getByText("sql-concat").closest("li")).toHaveTextContent("passed"));
    expect(screen.getByText("stripe-key-leak").closest("li")).toHaveTextContent("not in last run");
    expect(screen.getByRole("checkbox", { name: "Select run v7" })).toBeInTheDocument();
  });

  it("starts a run once and shows it on top as running (AC-17, AC-42)", async () => {
    const api = setup();
    await screen.findByText("sql-concat");
    await waitFor(() => expect(runButton()).toBeEnabled());
    fireEvent.click(runButton());
    fireEvent.click(runButton());
    expect(await screen.findByText("Running 0/2")).toBeInTheDocument();
    expect(api.writes()).toEqual([{ method: "POST", path: "/agents/a1/eval-runs", body: undefined }]);
    expect(runButton()).toBeDisabled();
  });

  it("toasts a server refusal to start (409 active run)", async () => {
    setup({
      start: () => ({ status: 409, body: { error: { code: "eval_run_active", message: "An eval run is already running: r1" } } }),
    });
    await screen.findByText("sql-concat");
    await waitFor(() => expect(runButton()).toBeEnabled());
    fireEvent.click(runButton());
    expect(await screen.findByText("An eval run is already running: r1")).toBeInTheDocument();
  });

  it("opens the case editor for a new case and for an existing case, and a run's detail", async () => {
    setup();
    await screen.findByText("sql-concat");

    fireEvent.click(screen.getByRole("button", { name: "New case" }));
    expect(within(screen.getByRole("dialog")).getByText("New eval case")).toBeInTheDocument();
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Edit sql-concat" }));
    expect(within(screen.getByRole("dialog")).getByText("Eval case · sql-concat")).toBeInTheDocument();
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Cancel" }));

    fireEvent.click(screen.getByRole("button", { name: "Open run v7" }));
    expect(await screen.findByRole("region", { name: "sql-concat" })).toBeInTheDocument();
  });

  it("opens the compare view for two selected runs and closes it", async () => {
    const older = runSummary({ id: "r6", agent_version: 6, started_at: "2026-12-19T10:00:00.000Z" });
    const api = setup({ runs: [FINISHED, older] });
    const compareUrls: string[] = [];
    // Route the compare request on top of setup's stub, keeping its other routes.
    const inner = globalThis.fetch;
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input));
      if (url.pathname !== "/eval-runs/compare") return inner(input, init);
      compareUrls.push(url.search);
      return new Response(
        JSON.stringify({
          base: older,
          head: FINISHED,
          same_dataset: true,
          deltas: { recall: 0, precision: 0, citation_accuracy: 0, cost_usd: 0, cases_passed: 0 },
          config_diff: {
            provider_changed: false,
            model_changed: false,
            strategy_changed: false,
            prompt: null,
            skills: { added: [], removed: [], version_changed: [] },
          },
          case_changes: [],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    });

    fireEvent.click(await screen.findByRole("checkbox", { name: "Select run v7" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Select run v6" }));
    fireEvent.click(screen.getByRole("button", { name: "Compare" }));

    const dialog = await screen.findByRole("dialog");
    expect(await within(dialog).findByText("Compare runs · v6 → v7")).toBeInTheDocument();
    expect(compareUrls).toEqual(["?base=r6&head=r7"]);
    expect(api.writes()).toEqual([]);

    const closeButtons = within(dialog).getAllByRole("button", { name: "Close" });
    fireEvent.click(closeButtons[closeButtons.length - 1]!);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("disables Run evals without cases", async () => {
    setup({ cases: [] });
    expect(await screen.findByText(/No eval cases yet/)).toBeInTheDocument();
    expect(runButton()).toBeDisabled();
  });
});
