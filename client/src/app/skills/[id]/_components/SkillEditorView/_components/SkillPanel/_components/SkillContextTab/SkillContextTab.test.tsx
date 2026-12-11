import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { MutationCache, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ContextDocumentList, Skill } from "@devdigest/shared";
import skillsMessages from "../../../../../../../../../../messages/en/skills.json";
import contextMessages from "../../../../../../../../../../messages/en/context.json";
import { mockFetch, type RouteResult } from "@/test/fetch-mock";
import { ToastProvider, notify } from "@/lib/toast";
import { SkillContextTab } from "./SkillContextTab";

vi.mock("@/lib/repo-context", () => ({ useActiveRepo: () => ({ repoId: "r1" }) }));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const SKILL: Skill = {
  id: "sk1",
  name: "layering-rules",
  description: "Check module boundaries.",
  type: "rubric",
  source: "manual",
  body: "# Rule",
  enabled: true,
  version: 2,
};

const LIST: ContextDocumentList = {
  files: [
    { path: "docs/architecture.md", type: "docs", tokens: 1200, too_large: false, size: 4800 },
    { path: "specs/api.md", type: "specs", tokens: 300, too_large: false, size: 1200 },
    { path: "insights/huge.md", type: "insights", tokens: null, too_large: true, size: 204_800 },
  ],
  truncated: false,
  globs: ["**/{specs,docs,insights}/**/*.md"],
};

function setup(opts: { paths?: string[]; list?: () => RouteResult; put?: () => RouteResult } = {}) {
  let current = opts.paths ?? ["specs/api.md"];
  const api = mockFetch({
    "GET /repos/r1/context": opts.list ?? (() => ({ body: LIST })),
    "GET /skills/sk1/context": () => ({ body: { paths: current } }),
    "PUT /skills/sk1/context": (body) => {
      if (opts.put) return opts.put();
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
      <NextIntlClientProvider locale="en" messages={{ skills: skillsMessages, context: contextMessages }}>
        <ToastProvider>
          <SkillContextTab skill={SKILL} />
        </ToastProvider>
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
  return api;
}

const serialized = () => screen.getByTestId("skill-context-serialized").textContent;

describe("SkillContextTab", () => {
  it("shows the title, count, inherit line and list, saves changes in order and serializes them", async () => {
    const api = setup({ paths: ["specs/api.md", "gone/old.md"] });
    expect(screen.getByRole("heading", { name: "Project context to use" })).toBeInTheDocument();
    expect(screen.getByText("Any agent using this skill inherits these documents.")).toBeInTheDocument();
    expect(await screen.findByText("2 attached")).toBeInTheDocument();
    expect(screen.queryByText(/^≈/)).not.toBeInTheDocument();
    expect(screen.getByText("Serializes as")).toBeInTheDocument();
    expect(serialized()).toBe("## Project context\nspecs/api.md\ngone/old.md");
    expect(screen.getByText("not found in this repo")).toBeInTheDocument();
    // Skill rows label the checkbox with the file name; the folder is shown beside it.
    expect(screen.getByRole("checkbox", { name: "huge.md" })).toBeDisabled();

    fireEvent.click(screen.getByRole("checkbox", { name: "architecture.md" }));
    await waitFor(() =>
      expect(api.writes().map((c) => c.body)).toEqual([
        { paths: ["specs/api.md", "gone/old.md", "docs/architecture.md"], repo_id: "r1" },
      ]),
    );
    fireEvent.keyDown(screen.getByRole("button", { name: /Reorder docs\/architecture\.md/ }), { key: "ArrowUp" });
    await waitFor(() => expect(api.writes()).toHaveLength(2));
    expect(api.writes()[1]!.body).toEqual({ paths: ["specs/api.md", "docs/architecture.md", "gone/old.md"], repo_id: "r1" });
    await waitFor(() => expect(serialized()).toBe("## Project context\nspecs/api.md\ndocs/architecture.md\ngone/old.md"));

    fireEvent.change(screen.getByLabelText("Filter documents…"), { target: { value: "ARCH" } });
    expect(screen.getAllByTestId("context-attach-row").map((r) => r.getAttribute("data-path"))).toEqual([
      "docs/architecture.md",
    ]);
  });

  it("rolls back and shows an error toast when saving fails", async () => {
    setup({ put: () => ({ status: 500, body: { error: { message: "Save failed" } } }) });
    await screen.findByText("1 attached");
    fireEvent.click(screen.getByRole("checkbox", { name: "architecture.md" }));
    expect(await screen.findByText("Save failed")).toBeInTheDocument();
    await waitFor(() => expect(serialized()).toBe("## Project context\nspecs/api.md"));
    expect(screen.getByText("1 attached")).toBeInTheDocument();
  });

  it("keeps the saved list and saves nothing while the clone is not ready", async () => {
    const api = setup({
      list: () => ({ status: 409, body: { error: { code: "clone_not_ready", message: "Clone not ready" } } }),
    });
    expect(await screen.findByText(/Documents are unavailable/)).toBeInTheDocument();
    expect(serialized()).toBe("## Project context\nspecs/api.md");
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
    expect(api.writes()).toEqual([]);
  });
});
