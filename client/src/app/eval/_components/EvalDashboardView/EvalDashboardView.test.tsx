import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { EvalDashboard, EvalRunMetrics, EvalRunSummary } from "@devdigest/shared";
import evalMessages from "../../../../../messages/en/eval.json";
import { mockFetch } from "@/test/fetch-mock";

// The shell needs the router, repo context and theme; the view is what is under test.
vi.mock("@/components/app-shell", () => ({
  AppShell: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

import { EvalDashboardView } from "./EvalDashboardView";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  push.mockReset();
});

const metrics = (o: Partial<EvalRunMetrics> = {}): EvalRunMetrics => ({
  recall: 0.82,
  precision: 0.91,
  citation_accuracy: 0.95,
  invalid_citations: 0,
  cases_total: 20,
  cases_scored: 20,
  cases_passed: 17,
  cases_errored: 0,
  must_find_total: 10,
  must_find_matched: 8,
  true_positives: 8,
  must_not_flag_hits: 0,
  duplicates: 0,
  unexpected: 0,
  ...o,
});

const run = (o: Partial<EvalRunSummary> & Pick<EvalRunSummary, "id">): EvalRunSummary => ({
  agent_id: "a1",
  agent_name: "Security Reviewer",
  status: "completed",
  started_at: "2026-12-20T09:14:00.000Z",
  finished_at: "2026-12-20T09:15:00.000Z",
  agent_version: 7,
  model: "gpt-4.1",
  provider: "openai",
  prompt_sha256: "0123456789abcdef",
  dataset_version: 3,
  dataset_hash: "h",
  progress: { done: 20, total: 20 },
  metrics: metrics(),
  cost_usd: 0.23,
  cost_complete: true,
  duration_ms: 60_000,
  error: null,
  ...o,
});

const LATEST = run({ id: "r7" });

const DASHBOARD: EvalDashboard = {
  agents: [
    { agent_id: "a1", name: "Security Reviewer", model: "gpt-4.1", enabled: true, cases_total: 20, last_run: LATEST },
    { agent_id: "a2", name: "<b>Custom Mentor</b>", model: "gpt-4o-mini", enabled: true, cases_total: 3, last_run: null },
  ],
  recent_runs: [
    run({ id: "r8", status: "running", metrics: null, progress: { done: 2, total: 20 }, agent_version: 8 }),
    LATEST,
    run({ id: "p4", agent_id: "a3", agent_name: "Performance Reviewer", status: "partial", agent_version: 4 }),
    run({ id: "p3", agent_id: "a3", agent_name: "Performance Reviewer", status: "failed", metrics: null, agent_version: 3 }),
  ],
};

function setup(body: EvalDashboard) {
  const api = mockFetch({ "GET /evals/dashboard": () => ({ body }) });
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <NextIntlClientProvider locale="en" timeZone="UTC" messages={{ eval: evalMessages }}>
        <EvalDashboardView />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
  return api;
}

describe("EvalDashboardView", () => {
  it("lists agents with their latest run or 'never run', and recent runs with status labels (AC-58, AC-59)", async () => {
    setup(DASHBOARD);
    const agents = await screen.findByRole("region", { name: "Agents" });
    const security = within(agents).getByRole("link", { name: "Security Reviewer" }).closest("tr")!;
    expect(security).toHaveTextContent("gpt-4.1");
    for (const text of ["20", "v7", "17/20", "82%", "91%", "95%"]) {
      expect(within(security).getByText(text)).toBeInTheDocument();
    }
    expect(within(security).getByText(/Dec 20, 2026/)).toBeInTheDocument();

    // Untrusted names stay plain text.
    const mentor = within(agents).getByRole("link", { name: "<b>Custom Mentor</b>" }).closest("tr")!;
    expect(mentor.querySelector("b")).toBeNull();
    expect(within(mentor).getByText("never run")).toBeInTheDocument();
    expect(within(mentor).getByText("3")).toBeInTheDocument();

    const recent = screen.getByRole("region", { name: "Recent runs" });
    const rows = within(recent).getAllByRole("row").slice(1);
    expect(rows).toHaveLength(4);
    expect(within(rows[0]!).getByText("running")).toBeInTheDocument();
    expect(within(rows[0]!).getByText("v8")).toBeInTheDocument();
    expect(within(rows[1]!).getByText("completed")).toBeInTheDocument();
    expect(within(rows[1]!).getByText("17/20")).toBeInTheDocument();
    expect(within(rows[2]!).getByText("partial")).toBeInTheDocument();
    expect(within(rows[2]!).getByText("Performance Reviewer")).toBeInTheDocument();
    expect(within(rows[3]!).getByText("failed")).toBeInTheDocument();
    expect(screen.queryByText(/No eval cases yet/)).toBeNull();
  });

  it("opens the agent's Evals tab from an agent row and from a run row (AC-60)", async () => {
    setup(DASHBOARD);
    const agents = await screen.findByRole("region", { name: "Agents" });
    const link = within(agents).getByRole("link", { name: "Security Reviewer" });
    expect(link).toHaveAttribute("href", "/agents/a1?tab=evals");

    fireEvent.click(within(agents).getByText("never run"));
    expect(push).toHaveBeenLastCalledWith("/agents/a2?tab=evals");

    const recent = screen.getByRole("region", { name: "Recent runs" });
    fireEvent.click(within(recent).getByText("partial"));
    expect(push).toHaveBeenLastCalledWith("/agents/a3?tab=evals");
  });

  it("shows the empty state while no agent has cases (AC-61)", async () => {
    setup({ agents: [], recent_runs: [] });
    expect(
      await screen.findByText("No eval cases yet. Turn a finding into an eval case or open an agent's Evals tab."),
    ).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Agents" })).toBeNull();
    expect(screen.queryByRole("table")).toBeNull();
  });
});
