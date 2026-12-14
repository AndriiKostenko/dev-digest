import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { PrBrief, PrFile, PrIntentRecord } from "@devdigest/shared";
import brief from "../../../../../../../../messages/en/brief.json";
import blast from "../../../../../../../../messages/en/blast.json";

// Data hooks mocked by alias (client/INSIGHTS.md); the cards themselves render for real.
const briefState = vi.fn();
const intentState = vi.fn();
vi.mock("@/lib/hooks/brief", () => ({
  usePrBrief: () => briefState(),
  useGenerateBrief: () => ({ mutate: vi.fn(), isPending: false }),
}));
vi.mock("@/lib/hooks/intent", () => ({
  usePrIntent: () => intentState(),
  useDeriveIntent: () => ({ mutate: vi.fn(), isPending: false, isError: false, error: null }),
}));
vi.mock("@/lib/hooks/blast", () => ({
  useBlastRadius: () => ({ isPending: true }),
}));

import { OverviewTab } from "./OverviewTab";

const FILES: PrFile[] = [
  { path: "src/a.ts", additions: 3, deletions: 1, patch: "@@ -1,1 +1,3 @@" },
  { path: "src/b.ts", additions: 1, deletions: 0, patch: "@@ -1,0 +1,1 @@" },
];

const BRIEF: PrBrief = {
  head_sha: "abc1234",
  generated_at: "2026-12-12T10:00:00.000Z",
  provider: "openrouter",
  model: "google/gemini-2.5-flash",
  summary: "Adds a rate limiter to the public API.",
  risks: [{ kind: "security", title: "Limiter bypass", explanation: "x", severity: "high", file_refs: ["src/b.ts"] }],
  review_focus: [{ file: "src/a.ts", line: 12, reason: "the bucket refill maths" }],
  inputs: [],
  dropped: { risks: 0, review_focus: 0 },
};

const INTENT: PrIntentRecord = {
  pr_id: "pr1",
  head_sha: "abc1234",
  summary: "Rate limit the public API.",
  in_scope: [],
  out_of_scope: [],
  confidence: "high",
  sources: [],
  missing_context: [],
  provider: "openrouter",
  model: "m",
  derived_at: "2026-12-12T09:00:00.000Z",
  trace: null,
};

const loaded = <T,>(data: T) => ({ isPending: false, isError: false, data, refetch: vi.fn() });
const failed = () => ({ isPending: false, isError: true, data: undefined, refetch: vi.fn() });

function renderTab(onOpenFile = vi.fn()) {
  render(
    <NextIntlClientProvider locale="en" timeZone="UTC" now={new Date("2026-12-12T10:05:00.000Z")} messages={{ brief, blast }}>
      <OverviewTab prId="pr1" prBody="PR description text" repoFullName="acme/api" headSha="abc1234" files={FILES} onOpenFile={onOpenFile} />
    </NextIntlClientProvider>,
  );
  return onOpenFile;
}

/** True when `a` comes before `b` in document order. */
const before = (a: Element, b: Element) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);

beforeEach(() => vi.clearAllMocks());
afterEach(cleanup);

describe("OverviewTab", () => {
  it("lays out summary → Intent (with Risk areas, even in its error state) | Blast → Review focus → Description, and opens files", () => {
    briefState.mockReturnValue(loaded({ brief: BRIEF, stale: false, current_head_sha: "abc1234" }));
    intentState.mockReturnValue(failed());
    const onOpenFile = renderTab();

    const order = [
      screen.getByText("PR brief"),
      screen.getByText(BRIEF.summary),
      screen.getByText("Intent"),
      screen.getByText("Blast radius"),
      screen.getByRole("heading", { name: /Review focus/ }),
      screen.getByText("Description"),
    ];
    order.slice(1).forEach((el, i) => expect(before(order[i]!, el)).toBe(true));

    // Risk areas sit inside the Intent card frame, below the Intent error (AC-2).
    const intentError = screen.getByRole("alert");
    expect(intentError).toHaveTextContent("Couldn't load the PR intent");
    const risks = screen.getByRole("region", { name: "Risk areas" });
    const intentFrame = risks.parentElement!.parentElement!;
    expect(intentFrame).toContainElement(intentError);
    expect(before(intentError, risks)).toBe(true);
    expect(screen.getByText("Blast radius").closest("section")).not.toContainElement(risks);

    // A changed-file ref opens it on Files changed (AC-20, AC-21).
    fireEvent.click(screen.getByRole("button", { name: "src/a.ts:12" }));
    expect(onOpenFile).toHaveBeenCalledWith("src/a.ts");
    fireEvent.click(screen.getByRole("button", { name: "src/b.ts" }));
    expect(onOpenFile).toHaveBeenLastCalledWith("src/b.ts");
  });

  it("keeps the Intent and Blast cards without a brief or when the brief query fails (AC-3, AC-4, AC-6)", () => {
    intentState.mockReturnValue(loaded({ intent: INTENT, stale: false, current_head_sha: "abc1234" }));
    for (const state of [failed(), loaded({ brief: null, stale: false, current_head_sha: "abc1234" })]) {
      briefState.mockReturnValue(state);
      renderTab();
      expect(screen.getByText(INTENT.summary)).toBeInTheDocument();
      expect(screen.getByText("Blast radius")).toBeInTheDocument();
      expect(screen.queryByRole("region", { name: "Risk areas" })).not.toBeInTheDocument();
      expect(screen.queryByRole("heading", { name: /Review focus/ })).not.toBeInTheDocument();
      cleanup();
    }

    briefState.mockReturnValue(failed());
    renderTab();
    expect(screen.getByText("Couldn't load the PR brief")).toBeInTheDocument();
  });
});
