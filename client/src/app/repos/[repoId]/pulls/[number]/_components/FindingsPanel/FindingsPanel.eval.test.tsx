/* FindingsPanel — "Turn into eval case" flow (SPEC-05 AC-1, AC-3, AC-7): the real draft hook over a
   stubbed fetch, with the same global MutationCache toast as lib/providers.tsx. */
import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { MutationCache, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { EvalCaseDraft, FindingRecord } from "@devdigest/shared";
import prReviewMessages from "../../../../../../../../messages/en/prReview.json";
import evalMessages from "../../../../../../../../messages/en/eval.json";
import { mockFetch, type RouteResult } from "@/test/fetch-mock";
import { ToastProvider, notify } from "@/lib/toast";

const push = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("@/lib/hooks/reviews", () => ({
  useFindingAction: () => ({ mutate: vi.fn(), isPending: false }),
}));

import { FindingsPanel } from "./FindingsPanel";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  push.mockClear();
});

const FINDING: FindingRecord = {
  id: "f1",
  severity: "CRITICAL",
  category: "security",
  title: "SQL built by string concatenation",
  file: "src/db.ts",
  start_line: 2,
  end_line: 2,
  rationale: "User input reaches the query.",
  suggestion: null,
  confidence: 0.9,
  kind: "finding",
  trifecta_components: null,
  evidence: null,
  review_id: "r1",
  accepted_at: "2026-12-20T10:00:00.000Z",
  dismissed_at: null,
};

const DRAFT: EvalCaseDraft = {
  agent_id: "a1",
  agent_name: "Security Reviewer",
  case: {
    name: "sql-built-by-string-concatenation",
    input_diff: "diff --git a/src/db.ts b/src/db.ts\n--- a/src/db.ts\n+++ b/src/db.ts\n@@ -1,2 +1,3 @@\n a\n+query(id)\n c",
    input_meta: { pr_title: "Add query", pr_body: "" },
    expectations: [{ kind: "must_find", file: "src/db.ts", start_line: 2, end_line: 2 }],
    source_finding_id: "f1",
  },
  requires_confirmation: false,
  warnings: [],
  existing_case_id: null,
};

function setup(opts: { evalEnabled?: boolean; draft?: () => RouteResult; findings?: FindingRecord[] } = {}) {
  const api = mockFetch({
    "POST /findings/f1/eval-case-draft": opts.draft ?? (() => ({ body: DRAFT })),
  });
  // Mirrors lib/providers.tsx: every failed mutation raises an error toast.
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    mutationCache: new MutationCache({ onError: (err) => notify.error(err.message) }),
  });
  render(
    <QueryClientProvider client={qc}>
      <NextIntlClientProvider locale="en" timeZone="UTC" messages={{ prReview: prReviewMessages, eval: evalMessages }}>
        <ToastProvider>
          <FindingsPanel findings={opts.findings ?? [FINDING]} prId="pr1" evalEnabled={opts.evalEnabled ?? true} />
        </ToastProvider>
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
  return api;
}

const BUTTON = { name: "Turn into eval case" };

describe("FindingsPanel — Turn into eval case", () => {
  it("shows no button when the review has no agent", () => {
    setup({ evalEnabled: false });
    expect(screen.getByText("SQL built by string concatenation")).toBeInTheDocument();
    expect(screen.queryByRole("button", BUTTON)).not.toBeInTheDocument();
  });

  it("keeps the button disabled with the hint for an undecided finding", () => {
    const api = setup({ findings: [{ ...FINDING, accepted_at: null }] });
    const button = screen.getByRole("button", BUTTON);
    expect(button).toBeDisabled();
    expect(button).toHaveAccessibleDescription("Accept or dismiss the finding first");
    fireEvent.click(button);
    expect(api.calls).toEqual([]);
  });

  it("requests one draft and opens the editor prefilled with it", async () => {
    const api = setup();
    fireEvent.click(screen.getByRole("button", BUTTON));
    fireEvent.click(screen.getByRole("button", BUTTON));
    expect(await screen.findByRole("dialog")).toBeInTheDocument();
    expect(screen.getByLabelText(/Name/)).toHaveValue("sql-built-by-string-concatenation");
    expect(screen.getByText("Security Reviewer · simulate a PR and assert the expected output")).toBeInTheDocument();
    expect(api.writes()).toEqual([{ method: "POST", path: "/findings/f1/eval-case-draft", body: undefined }]);

    // Cancel closes the editor without saving anything.
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(api.writes()).toHaveLength(1);
  });

  it("toasts a 422 and does not open the editor", async () => {
    setup({
      draft: () => ({
        status: 422,
        body: { error: { code: "eval_draft_unavailable", message: "The finding's file has no stored patch" } },
      }),
    });
    fireEvent.click(screen.getByRole("button", BUTTON));
    expect(await screen.findByText("The finding's file has no stored patch")).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("goes to the agent's Evals tab from Open existing case", async () => {
    setup({ draft: () => ({ body: { ...DRAFT, existing_case_id: "c9" } }) });
    fireEvent.click(screen.getByRole("button", BUTTON));
    fireEvent.click(await screen.findByRole("button", { name: "Open existing case" }));
    expect(push).toHaveBeenCalledWith("/agents/a1?tab=evals");
  });
});
