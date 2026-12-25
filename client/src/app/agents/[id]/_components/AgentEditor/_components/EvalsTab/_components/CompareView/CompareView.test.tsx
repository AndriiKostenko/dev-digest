import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { EvalRunComparison } from "@devdigest/shared";
import { mockFetch } from "@/test/fetch-mock";
import { MESSAGES, metrics, runSummary } from "../../test-fixtures";
import { CompareView } from "./CompareView";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function comparison(o: Partial<EvalRunComparison> = {}): EvalRunComparison {
  return {
    base: runSummary({
      id: "r6",
      agent_version: 6,
      metrics: metrics({ recall: 0.78, precision: 0.93, citation_accuracy: 0.94 }),
      cost_usd: 0.21,
    }),
    head: runSummary({
      id: "r7",
      agent_version: 7,
      metrics: metrics({ recall: 0.82, precision: 0.91, citation_accuracy: 0.95 }),
      cost_usd: 0.23,
    }),
    same_dataset: true,
    deltas: { recall: 0.04, precision: -0.02, citation_accuracy: 0.01, cost_usd: 0.02, cases_passed: 1 },
    config_diff: {
      provider_changed: false,
      model_changed: false,
      strategy_changed: false,
      prompt: null,
      skills: { added: [], removed: [], version_changed: [] },
    },
    case_changes: [],
    ...o,
  };
}

function setup(body: EvalRunComparison | { status: number; body: unknown }) {
  const api = mockFetch({
    "GET /eval-runs/compare": () => ("status" in body ? body : { body }),
  });
  const onClose = vi.fn();
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <NextIntlClientProvider locale="en" timeZone="UTC" messages={MESSAGES}>
        <CompareView base="r6" head="r7" onClose={onClose} />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
  return { api, onClose };
}

describe("CompareView", () => {
  it("shows old → new metrics with signed deltas, unchanged config and no Promote action (AC-49, AC-55)", async () => {
    const { api, onClose } = setup(comparison());
    expect(await screen.findByText("Compare runs · v6 → v7")).toBeInTheDocument();
    expect(api.calls[0]).toMatchObject({ method: "GET", path: "/eval-runs/compare" });

    const recall = screen.getByRole("group", { name: "Recall" });
    expect(within(recall).getByText("78%")).toBeInTheDocument();
    expect(within(recall).getByText("82%")).toBeInTheDocument();
    expect(within(recall).getByText("▲ +4pt")).toBeInTheDocument();
    expect(within(screen.getByRole("group", { name: "Precision" })).getByText("▼ -2pt")).toBeInTheDocument();
    expect(within(screen.getByRole("group", { name: "Citation accuracy" })).getByText("▲ +1pt")).toBeInTheDocument();
    const cost = screen.getByRole("group", { name: "Cost" });
    expect(within(cost).getByText(/^▲ \+\$0\.02/)).toBeInTheDocument();

    expect(screen.getByText("System prompt unchanged")).toBeInTheDocument();
    expect(screen.getByText("No model, provider, strategy or skill changes")).toBeInTheDocument();
    expect(screen.getByText("No case changed its result")).toBeInTheDocument();
    expect(screen.queryByText(/Different datasets/)).toBeNull();
    expect(screen.queryByText(/Cases scored/)).toBeNull();
    expect(screen.queryByRole("button", { name: /promote/i })).toBeNull();
    expect(screen.queryByText(/promote/i)).toBeNull();

    const [closeX, closeFooter] = screen.getAllByRole("button", { name: "Close" });
    expect(closeFooter).toBeDefined();
    fireEvent.click(closeX!);
    expect(onClose).toHaveBeenCalled();
  });

  it("shows the prompt line diff, config changes, dataset warning, flipped cases and scored counts (AC-50–AC-53, AC-56)", async () => {
    setup(
      comparison({
        base: runSummary({
          id: "r6",
          agent_version: 6,
          dataset_version: 3,
          model: "gpt-4o",
          status: "partial",
          metrics: metrics({ cases_scored: 18, cases_total: 20 }),
        }),
        head: runSummary({ id: "r7", agent_version: 7, dataset_version: 5, model: "gpt-4.1" }),
        same_dataset: false,
        config_diff: {
          provider_changed: false,
          model_changed: true,
          strategy_changed: true,
          prompt: {
            base: "Review for security.\nReturn at most 5 findings.",
            head: "Review for security.\n<img src=x onerror=alert(1)>\nReturn at most 5 findings.",
          },
          skills: {
            added: [{ id: "s1", name: "secrets-scan" }],
            removed: [{ id: "s2", name: "style-guide" }],
            version_changed: [{ id: "s3", name: "sql-injection" }],
          },
        },
        case_changes: [
          { case_id: "c1", name: "sql-concat", base_pass: true, head_pass: false },
          { case_id: "c2", name: "ssrf-fetch", base_pass: false, head_pass: true },
        ],
      }),
    );

    const warning = await screen.findByRole("alert");
    expect(warning).toHaveTextContent(
      "Different datasets (v3 vs v5): metric deltas are not directly comparable",
    );
    expect(screen.getByText("Cases scored: 18 of 20 → 20 of 20")).toBeInTheDocument();

    const diff = screen.getByTestId("prompt-diff");
    // Unchanged lines keep a two-space prefix; the added line is marked with "+ " (not colour alone).
    expect(diff.textContent).toBe("  Review for security.+ <img src=x onerror=alert(1)>  Return at most 5 findings.");
    expect(within(diff).getByText("+ <img src=x onerror=alert(1)>")).toBeInTheDocument();
    expect(diff.querySelector("img")).toBeNull();
    expect(screen.getByText("- v6 (old)")).toBeInTheDocument();
    expect(screen.getByText("+ v7 (new)")).toBeInTheDocument();

    const config = screen.getByRole("region", { name: "Config changes" });
    expect(within(config).getByText("Model: gpt-4o → gpt-4.1")).toBeInTheDocument();
    expect(within(config).getByText("Strategy changed")).toBeInTheDocument();
    expect(within(config).getByText("Skill added: secrets-scan")).toBeInTheDocument();
    expect(within(config).getByText("Skill removed: style-guide")).toBeInTheDocument();
    expect(within(config).getByText("Skill version changed: sql-injection")).toBeInTheDocument();
    expect(within(config).queryByText(/^Provider:/)).toBeNull();

    const cases = screen.getByRole("region", { name: "Cases that changed" });
    expect(within(cases).getByText("sql-concat: passed → failed")).toBeInTheDocument();
    expect(within(cases).getByText("ssrf-fetch: failed → passed")).toBeInTheDocument();
  });

  it("shows the server's 422 message when the runs cannot be compared", async () => {
    setup({ status: 422, body: { error: { message: "Run r6 is not finished" } } });
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not compare these runs: Run r6 is not finished");
  });
});
