import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { MutationCache, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { Agent, ContextDocumentList } from "@devdigest/shared";
import agentsMessages from "../../../../../../../../messages/en/agents.json";
import contextMessages from "../../../../../../../../messages/en/context.json";
import { mockFetch, type RouteResult } from "@/test/fetch-mock";
import { ToastProvider, notify } from "@/lib/toast";
import { ContextTab } from "./ContextTab";

const repo = vi.hoisted(() => ({ repoId: "r1" as string | null }));
vi.mock("@/lib/repo-context", () => ({ useActiveRepo: () => ({ repoId: repo.repoId }) }));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  repo.repoId = "r1";
});

const AGENT: Agent = {
  id: "ag1",
  name: "Architecture Reviewer",
  description: "",
  provider: "openai",
  model: "gpt-4.1",
  system_prompt: "Review.",
  output_schema: null,
  strategy: "single-pass",
  ci_fail_on: "critical",
  repo_intel: true,
  enabled: true,
  version: 3,
};

const LIST: ContextDocumentList = {
  files: [
    { path: "docs/architecture.md", type: "docs", tokens: 1200, too_large: false, size: 4800 },
    { path: "specs/api.md", type: "specs", tokens: 300, too_large: false, size: 1200 },
  ],
  truncated: false,
  globs: ["**/{specs,docs,insights}/**/*.md"],
};

function setup(opts: { paths?: string[]; list?: () => RouteResult; put?: (body: unknown) => RouteResult } = {}) {
  let current = opts.paths ?? ["specs/api.md"];
  const api = mockFetch({
    "GET /repos/r1/context": opts.list ?? (() => ({ body: LIST })),
    "GET /agents/ag1/context": () => ({ body: { paths: current } }),
    "PUT /agents/ag1/context": (body) => {
      if (opts.put) return opts.put(body);
      current = (body as { paths: string[] }).paths;
      return { body: { paths: current } };
    },
  });
  // Mirrors lib/providers.tsx: every failed mutation raises an error toast.
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    mutationCache: new MutationCache({ onError: (err) => notify.error(err.message) }),
  });
  render(
    <QueryClientProvider client={qc}>
      <NextIntlClientProvider locale="en" messages={{ agents: agentsMessages, context: contextMessages }}>
        <ToastProvider>
          <ContextTab agent={AGENT} />
        </ToastProvider>
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
  return api;
}

const rowPaths = () => screen.getAllByTestId("context-attach-row").map((r) => r.getAttribute("data-path"));

describe("agent ContextTab", () => {
  it("attaches a document and saves the full ordered list with the active repo id", async () => {
    const api = setup();
    expect(await screen.findByText("1 of 2 attached")).toBeInTheDocument();
    expect(screen.getByText("≈ 300 tokens")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("checkbox", { name: "docs/architecture.md" }));
    await waitFor(() =>
      expect(api.writes().map((c) => c.body)).toEqual([{ paths: ["specs/api.md", "docs/architecture.md"], repo_id: "r1" }]),
    );
    expect(await screen.findByText("2 of 2 attached")).toBeInTheDocument();
    expect(screen.getByText("≈ 1,500 tokens")).toBeInTheDocument();

    fireEvent.keyDown(screen.getByRole("button", { name: /Reorder docs\/architecture\.md/ }), { key: "ArrowUp" });
    await waitFor(() => expect(api.writes()).toHaveLength(2));
    expect(api.writes()[1]!.body).toEqual({ paths: ["docs/architecture.md", "specs/api.md"], repo_id: "r1" });
    await waitFor(() => expect(rowPaths()).toEqual(["docs/architecture.md", "specs/api.md"]));
  });

  it("restores the previous list and shows an error toast when saving fails", async () => {
    let fail!: () => void;
    setup({
      put: () =>
        new Promise((resolve) => {
          fail = () => resolve({ status: 400, body: { error: { code: "document_too_large", message: "Document is too large" } } });
        }),
    });
    await screen.findByText("1 of 2 attached");
    fireEvent.click(screen.getByRole("checkbox", { name: "docs/architecture.md" }));
    expect(await screen.findByText("2 of 2 attached")).toBeInTheDocument();
    fail();
    expect(await screen.findByText("Document is too large")).toBeInTheDocument();
    expect(await screen.findByText("1 of 2 attached")).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: "docs/architecture.md" })).toHaveAttribute("aria-checked", "false");
  });

  it("shows documents as unavailable while the clone is not ready and keeps the saved list", async () => {
    const api = setup({
      paths: ["specs/api.md", "docs/architecture.md"],
      list: () => ({ status: 409, body: { error: { code: "clone_not_ready", message: "Clone not ready" } } }),
    });
    expect(await screen.findByText(/Documents are unavailable/)).toBeInTheDocument();
    expect(screen.getByRole("list", { name: "Attached" })).toHaveTextContent("specs/api.md");
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
    expect(api.writes()).toEqual([]);
  });

  it("is unavailable without an active repo and never lists documents", async () => {
    repo.repoId = null;
    const api = setup();
    expect(await screen.findByText(/Documents are unavailable/)).toBeInTheDocument();
    expect(api.calls.some((c) => c.path.startsWith("/repos/"))).toBe(false);
  });
});
