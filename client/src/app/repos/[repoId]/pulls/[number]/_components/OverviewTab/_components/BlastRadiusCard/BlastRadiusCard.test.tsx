import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { BlastResponse } from "@devdigest/shared";
import blast from "../../../../../../../../../../messages/en/blast.json";

// Hook mocked by alias (client insights): the card is under test, not React Query.
const queryState = vi.fn();
vi.mock("@/lib/hooks/blast", () => ({
  useBlastRadius: () => queryState(),
}));

import { BlastRadiusCard } from "./BlastRadiusCard";

const BLAST: BlastResponse = {
  changed_symbols: [
    { name: "formatCost", file: "src/lib/format.ts", kind: "function" },
    { name: "parseDiff", file: "src/lib/diff.ts", kind: "function" },
  ],
  downstream: [
    {
      symbol: "formatCost",
      callers: [
        { name: "getCost", file: "src/api/public/index.ts", line: 23 },
        { name: "nightlyReport", file: "src/jobs/report.ts", line: 8 },
      ],
      endpoints_affected: ["GET /cost", "GET /report"],
      crons_affected: ["0 0 * * *"],
    },
    {
      symbol: "parseDiff",
      callers: [{ name: "loadDiff", file: "src/diff/load.ts", line: 4 }],
      endpoints_affected: ["GET /cost"],
      crons_affected: [],
    },
  ],
  summary: "2 symbols · 3 callers · 2 endpoints · 1 cron",
  degraded: false,
  degraded_reason: null,
};

const loaded = (data: BlastResponse) => ({ isPending: false, isError: false, data, refetch: vi.fn() });

function renderCard(repoFullName: string | null = "acme/web") {
  return render(
    <NextIntlClientProvider locale="en" timeZone="UTC" messages={{ blast }}>
      <BlastRadiusCard prId="pr1" repoFullName={repoFullName} headSha="abc" />
    </NextIntlClientProvider>,
  );
}

beforeEach(() => vi.clearAllMocks());
afterEach(cleanup);

/** Summary row items as "<count><label>", e.g. "1cron" (number and plural label in one item). */
const statTexts = () =>
  within(screen.getByRole("list", { name: "Blast radius summary" }))
    .getAllByRole("listitem")
    .map((li) => li.textContent);

describe("BlastRadiusCard", () => {
  it("shows a loading status while pending", () => {
    queryState.mockReturnValue({ isPending: true, data: undefined, refetch: vi.fn() });
    renderCard();
    expect(screen.getByRole("status")).toHaveAttribute("aria-busy", "true");
  });

  it("shows an error with retry that refetches", () => {
    const refetch = vi.fn();
    queryState.mockReturnValue({ isPending: false, isError: true, data: undefined, refetch });
    renderCard();
    expect(screen.getByText("Couldn't load the blast radius.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /retry/i }));
    expect(refetch).toHaveBeenCalled();
  });

  it("shows stats, expands the first symbol, links callers to GitHub and toggles rows", () => {
    queryState.mockReturnValue(loaded(BLAST));
    renderCard();

    expect(screen.queryByRole("note")).not.toBeInTheDocument();
    expect(statTexts()).toEqual(["2symbols", "3callers", "2endpoints", "1cron"]);

    const first = screen.getByRole("button", { name: "Collapse formatCost" });
    expect(first).toHaveAttribute("aria-expanded", "true");
    expect(first).toHaveTextContent("2 callers");
    const second = screen.getByRole("button", { name: "Expand parseDiff" });
    expect(second).toHaveAttribute("aria-expanded", "false");
    expect(second).toHaveTextContent("1 caller");

    const link = screen.getByRole("link", { name: "src/api/public/index.ts:23" });
    expect(link).toHaveAttribute("href", "https://github.com/acme/web/blob/abc/src/api/public/index.ts#L23");
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
    // Caller name lives in the tooltip (Tree design shows only file:line).
    expect(link.closest("[title]")).toHaveAttribute("title", "getCost · src/api/public/index.ts:23");

    expect(within(screen.getByRole("list", { name: "Endpoints" })).getAllByRole("listitem")).toHaveLength(2);
    expect(within(screen.getByRole("list", { name: "Cron jobs" })).getByText("0 0 * * *")).toBeInTheDocument();
    expect(screen.queryByText("src/diff/load.ts:4")).not.toBeInTheDocument();

    fireEvent.click(second);
    expect(screen.getByRole("link", { name: "src/diff/load.ts:4" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Collapse formatCost" }));
    expect(screen.queryByRole("link", { name: "src/api/public/index.ts:23" })).not.toBeInTheDocument();
  });

  it("renders caller locations as plain text without a repo name", () => {
    queryState.mockReturnValue(loaded(BLAST));
    renderCard(null);
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
    expect(screen.getByText("src/api/public/index.ts:23")).toBeInTheDocument();
  });

  it("shows the degraded marker with its reason above the data that came back", () => {
    queryState.mockReturnValue(loaded({ ...BLAST, degraded: true, degraded_reason: "index_partial" }));
    renderCard();
    const note = screen.getByRole("note");
    expect(note).toHaveTextContent("Index incomplete");
    expect(note).toHaveTextContent("The repo index is only partly built");
    expect(screen.getByRole("button", { name: "Collapse formatCost" })).toBeInTheDocument();
  });

  it("shows a clear text when no symbol has callers", () => {
    queryState.mockReturnValue(loaded({ ...BLAST, downstream: [] }));
    renderCard();
    expect(screen.getByText("2 changed symbol(s), no downstream callers found.")).toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    // R2: the summary row stays visible next to the empty-state text.
    expect(statTexts()).toEqual(["2symbols", "0callers", "0endpoints", "0crons"]);
  });
});
