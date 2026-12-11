import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { act, render, screen, cleanup, fireEvent, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { ContextDocumentList } from "@devdigest/shared";
import context from "../../../../../../../messages/en/context.json";

// The shell needs the router, repo context and theme; the view is what is under test.
vi.mock("@/components/app-shell", () => ({
  AppShell: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
const nav = vi.hoisted(() => ({ search: new URLSearchParams(), replace: vi.fn() }));
vi.mock("next/navigation", () => ({
  useParams: () => ({ repoId: "r1" }),
  useSearchParams: () => nav.search,
  useRouter: () => ({ replace: nav.replace }),
  usePathname: () => "/repos/r1/context",
}));
vi.mock("@/lib/repo-context", () => ({
  useActiveRepo: () => ({ activeRepo: { id: "r1", full_name: "acme/payments-api" } }),
  useRepoNotFound: () => false,
}));

// Query-like results the hooks return; each test sets what it needs.
const q = vi.hoisted(() => ({
  list: {} as Record<string, unknown>,
  doc: {} as Record<string, unknown>,
  usage: {} as Record<string, unknown>,
  refresh: {} as Record<string, unknown>,
  repos: {} as Record<string, unknown>,
  docCalls: [] as Array<[string, string | null | undefined]>,
}));
vi.mock("@/lib/hooks/project-context", () => ({
  useContextDocuments: () => q.list,
  useContextDocument: (repoId: string, path: string | null | undefined) => {
    q.docCalls.push([repoId, path]);
    return q.doc;
  },
  useContextUsage: () => q.usage,
}));
vi.mock("@/lib/hooks/core", () => ({ useRefreshRepo: () => q.refresh, useRepos: () => q.repos }));

import { ProjectContextView } from "./ProjectContextView";

const LIST: ContextDocumentList = {
  files: [
    { path: "docs/architecture.md", type: "docs", tokens: 1234, too_large: false },
    { path: ".devdigest/specs/payments.md", type: "specs", tokens: 87, too_large: false },
    { path: "insights/huge.md", type: "insights", tokens: null, too_large: true },
  ],
  truncated: false,
  globs: ["**/{specs,docs,insights}/**/*.md"],
};

const ok = (data: unknown) => ({ data, isLoading: false, isError: false, error: null, refetch: vi.fn(), isRefetching: false });

function renderView() {
  return render(
    <NextIntlClientProvider locale="en" timeZone="UTC" messages={{ context }}>
      <ProjectContextView />
    </NextIntlClientProvider>,
  );
}

beforeEach(() => {
  nav.search = new URLSearchParams();
  nav.replace.mockReset();
  q.list = ok(LIST);
  q.doc = ok({ ...LIST.files[0], content: "# Architecture\n\nModule api/ does not import db/." });
  q.usage = ok({ path: "docs/architecture.md", agents: 3 });
  q.refresh = { mutate: vi.fn(), isPending: false, error: null };
  q.repos = ok([{ id: "r1", last_polled_at: "2026-12-01T10:00:00.000Z" }]);
  q.docCalls = [];
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("ProjectContextView", () => {
  it("lists documents with type and tokens, previews the selected one as Markdown and selects by keyboard", () => {
    renderView();

    const list = screen.getByRole("list", { name: "Documents" });
    const rows = within(list).getAllByRole("button");
    expect(rows).toHaveLength(3);
    expect(rows[0]).toHaveTextContent("docs/architecture.md");
    expect(rows[0]).toHaveTextContent("docs");
    expect(rows[0]).toHaveTextContent("1,234 tokens");
    expect(rows[1]).toHaveTextContent("specs");
    expect(rows[2]).toHaveTextContent("too large");

    // AC-13: the first document is selected and rendered by the Markdown primitive.
    expect(rows[0]).toHaveAttribute("aria-current", "true");
    expect(screen.getByRole("heading", { name: "Architecture" })).toBeInTheDocument();
    // AC-55
    expect(screen.getByTestId("context-used-by")).toHaveTextContent("Used by 3 agents");

    // NFR-5: rows are native buttons, so Tab focuses them and Enter/Space activates them
    // (user-event is not installed; the native activation is a click).
    const row = rows[1]!;
    expect(row.tagName).toBe("BUTTON");
    row.focus();
    expect(row).toHaveFocus();
    fireEvent.click(row);
    expect(nav.replace).toHaveBeenCalledWith("/repos/r1/context?path=.devdigest%2Fspecs%2Fpayments.md", {
      scroll: false,
    });
  });

  it("selects the document named by ?path= and shows a not-found state for a path that is not listed", () => {
    nav.search = new URLSearchParams({ path: ".devdigest/specs/payments.md" });
    renderView();
    expect(screen.getByRole("button", { name: /payments\.md/ })).toHaveAttribute("aria-current", "true");
    expect(q.docCalls.at(-1)).toEqual(["r1", ".devdigest/specs/payments.md"]);

    // A "Specs read" link to a document that no longer exists: never fetched, no fallback preview.
    cleanup();
    q.docCalls = [];
    nav.search = new URLSearchParams({ path: "docs/old.md" });
    renderView();
    expect(q.docCalls).toEqual([]);
    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent("Document not found");
    expect(alert).toHaveTextContent("docs/old.md is not among this repo’s documents.");
    expect(screen.queryByRole("heading", { name: "Architecture" })).not.toBeInTheDocument();
    expect(screen.queryByTestId("context-used-by")).not.toBeInTheDocument();
    const rows = within(screen.getByRole("list", { name: "Documents" })).getAllByRole("button");
    expect(rows.every((r) => !r.hasAttribute("aria-current"))).toBe(true);

    // The list still works: picking a document replaces the bad path.
    fireEvent.click(rows[0]!);
    expect(nav.replace).toHaveBeenCalledWith("/repos/r1/context?path=docs%2Farchitecture.md", { scroll: false });
  });

  it("does not fetch a too-large document and explains why", () => {
    nav.search = new URLSearchParams({ path: "insights/huge.md" });
    renderView();
    expect(screen.getByText(/larger than 100 KB/)).toBeInTheDocument();
    expect(q.docCalls.at(-1)).toEqual(["r1", null]);
  });

  it("hides the Used by counter when the usage request fails and still shows the preview", () => {
    q.usage = { data: undefined, isLoading: false, isError: true, error: new Error("boom") };
    renderView();
    expect(screen.queryByTestId("context-used-by")).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Architecture" })).toBeInTheDocument();
  });

  it("shows a loading state while the list loads", () => {
    q.list = { data: undefined, isLoading: true, isError: false, error: null, refetch: vi.fn() };
    renderView();
    expect(screen.getByTestId("context-loading")).toBeInTheDocument();
    expect(screen.queryByRole("list")).not.toBeInTheDocument();
  });

  it("shows the API error with a retry button that refetches", () => {
    const refetch = vi.fn();
    q.list = {
      data: undefined,
      isLoading: false,
      isError: true,
      error: new Error("The repo clone is not ready yet."),
      refetch,
    };
    renderView();
    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent("Couldn’t load documents");
    expect(alert).toHaveTextContent("The repo clone is not ready yet.");
    fireEvent.click(within(alert).getByRole("button", { name: "Retry" }));
    expect(refetch).toHaveBeenCalled();
  });

  it("shows the empty state naming the searched globs, without an add button", () => {
    q.list = ok({ files: [], truncated: false, globs: ["**/{specs,docs,insights}/**/*.md"] });
    renderView();
    expect(screen.getByText("No spec files yet")).toBeInTheDocument();
    expect(screen.getByText(/\*\*\/\{specs,docs,insights\}\/\*\*\/\*\.md/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /add/i })).not.toBeInTheDocument();
    expect(screen.getAllByRole("button")).toHaveLength(1); // Resync only
  });

  it("shows a banner when the list is truncated", () => {
    const files = Array.from({ length: 1000 }, (_, i) => ({
      path: `docs/d${i}.md`,
      type: "docs" as const,
      tokens: 1,
      too_large: false,
    }));
    q.list = ok({ files, truncated: true, globs: LIST.globs });
    renderView();
    expect(screen.getByRole("status")).toHaveTextContent("Only the first 1,000 documents are listed.");
  });

  it("Resync refreshes the repo, waits for the clone job to finish, then reloads the document list", () => {
    const refetch = vi.fn();
    q.list = { ...ok(LIST), refetch };
    const mutate = vi.fn((_id: string, opts: { onSuccess: () => void }) => opts.onSuccess());
    q.refresh = { mutate, isPending: false, error: null };
    const view = renderView();
    fireEvent.click(screen.getByRole("button", { name: "Resync" }));
    expect(mutate).toHaveBeenCalledWith("r1", expect.anything());

    // The refresh endpoint only enqueued the clone: the list is not reloaded yet.
    expect(refetch).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Resyncing…" })).toBeInTheDocument();

    // The clone job finished: it bumped the repo's last_polled_at.
    q.repos = ok([{ id: "r1", last_polled_at: "2026-12-01T10:05:00.000Z" }]);
    view.rerender(
      <NextIntlClientProvider locale="en" timeZone="UTC" messages={{ context }}>
        <ProjectContextView />
      </NextIntlClientProvider>,
    );
    expect(refetch).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "Resync" })).toBeInTheDocument();
  });

  it("Resync reloads the list after a time limit when the clone job never reports back", () => {
    vi.useFakeTimers();
    const refetch = vi.fn();
    q.list = { ...ok(LIST), refetch };
    q.refresh = { mutate: vi.fn((_id: string, opts: { onSuccess: () => void }) => opts.onSuccess()), isPending: false, error: null };
    renderView();
    fireEvent.click(screen.getByRole("button", { name: "Resync" }));
    expect(refetch).not.toHaveBeenCalled();

    act(() => vi.advanceTimersByTime(120_000));
    expect(refetch).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "Resync" })).toBeInTheDocument();
  });
});
