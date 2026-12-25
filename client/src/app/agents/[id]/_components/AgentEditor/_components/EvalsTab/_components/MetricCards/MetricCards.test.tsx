import { describe, it, expect, afterEach } from "vitest";
import { screen, cleanup } from "@testing-library/react";
import { metrics, renderWithIntl, runSummary } from "../../test-fixtures";
import { MetricCards } from "./MetricCards";

afterEach(cleanup);

const card = (label: string) => screen.getByText(label).parentElement!;

describe("MetricCards", () => {
  it("shows the latest finished run with signed, arrowed deltas to the previous one (AC-43)", () => {
    renderWithIntl(
      <MetricCards
        runs={[
          runSummary({ id: "r3", status: "running", metrics: null }),
          runSummary({ id: "r2", metrics: metrics({ recall: 0.82, precision: 0.91, citation_accuracy: 0.95, cases_passed: 17 }) }),
          runSummary({ id: "r1", status: "failed", metrics: null }),
          runSummary({ id: "r0", metrics: metrics({ recall: 0.78, precision: 0.93, citation_accuracy: 0.95, cases_passed: 18 }) }),
        ]}
      />,
    );
    expect(card("Recall")).toHaveTextContent("82%▲ +4pt");
    expect(card("Precision")).toHaveTextContent("91%▼ -2pt");
    expect(card("Citation accuracy")).toHaveTextContent("95%→ ±0pt1 invalid citation");
    expect(card("Cases passed")).toHaveTextContent("17/20▼ -1");
    expect(screen.queryByText(/metrics over/)).not.toBeInTheDocument();
  });

  it("renders null ratios as a dash, scopes a partial run, and shows no delta without a previous run (AC-29, AC-38)", () => {
    renderWithIntl(
      <MetricCards
        runs={[
          runSummary({
            id: "r1",
            status: "partial",
            metrics: metrics({ precision: null, cases_scored: 18, cases_total: 20, invalid_citations: 0 }),
          }),
        ]}
      />,
    );
    expect(card("Precision")).toHaveTextContent(/^Precision—$/);
    expect(card("Recall")).toHaveTextContent(/^Recall80%$/);
    expect(screen.getByText("metrics over 18 of 20 cases")).toBeInTheDocument();
  });

  it("asks for a run when nothing finished yet", () => {
    renderWithIntl(<MetricCards runs={[runSummary({ id: "r1", status: "failed", metrics: null })]} />);
    expect(screen.getByText("No finished run yet. Run evals to get metrics.")).toBeInTheDocument();
  });
});
