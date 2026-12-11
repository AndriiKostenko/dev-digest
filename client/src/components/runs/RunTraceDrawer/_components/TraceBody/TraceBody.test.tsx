import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { RunTrace } from "@devdigest/shared";
import messages from "../../../../../../messages/en/runs.json";
import { TraceBody } from "./TraceBody";

afterEach(cleanup);

const TRACE: RunTrace = {
  config: { agent: "Test Quality Reviewer", version: "4", provider: "openai", model: "gpt-4.1", pr: 485, source: "local" },
  stats: { duration_ms: 8200, tokens_in: 12000, tokens_out: 1500, findings: 2, grounding: "2/2 passed" },
  prompt_assembly: {
    system: "You review tests.",
    skills: "## Skills\n### test-branch-coverage",
    skills_tokens: 1234,
    skills_used: [
      { id: "s1", name: "test-branch-coverage", version: 2, tokens: 800 },
      { id: "s2", name: "test-corner-cases", version: 1, tokens: 434 },
    ],
    memory: null,
    specs: null,
    user: "Review PR #485",
  },
  tool_calls: [],
  raw_output: "{}",
  memory_pulled: [],
  specs_read: [],
  log: [],
};

function renderBody(trace: RunTrace, repoId?: string | null) {
  render(
    <NextIntlClientProvider locale="en" messages={{ runs: messages }}>
      <TraceBody trace={trace} findings={[]} repoId={repoId} />
    </NextIntlClientProvider>,
  );
  fireEvent.click(screen.getByText("Prompt assembly")); // collapsed by default
}

const SPECS_TEXT = "## Project context\n<doc path=\"docs/arch.md\">api/ must not import db/</doc>";
const CONTEXT_TRACE: RunTrace = {
  ...TRACE,
  prompt_assembly: { ...TRACE.prompt_assembly, specs: SPECS_TEXT, specs_tokens: 1500 },
  specs_read: ["docs/arch.md", "docs/old.md", "docs/long.md"],
  project_context: [
    { path: "docs/arch.md", tokens: 1200, status: "read" },
    { path: "docs/old.md", tokens: 0, status: "missing" },
    { path: "docs/long.md", tokens: 300, status: "cut" },
  ],
};

describe("TraceBody — project context", () => {
  it("lists each spec with tokens and status, linking to the repo's Project Context preview", () => {
    renderBody(CONTEXT_TRACE, "repo-1");
    const arch = screen.getByRole("link", { name: "docs/arch.md" });
    expect(arch).toHaveAttribute("href", "/repos/repo-1/context?path=docs%2Farch.md");
    expect(arch.parentElement).toHaveTextContent("docs/arch.md1,200 tokensread");
    expect(screen.getByRole("link", { name: "docs/old.md" }).parentElement).toHaveTextContent(
      "docs/old.md0 tokensmissing",
    );
    expect(screen.getByRole("link", { name: "docs/long.md" }).parentElement).toHaveTextContent(
      "docs/long.md300 tokenscut",
    );
  });

  it("shows the attached-specs block collapsed with its token total, and expands to the full text", () => {
    renderBody(CONTEXT_TRACE, "repo-1");
    const label = screen.getByText("Project context — attached specs (untrusted) · 1,500 tokens");
    expect(screen.queryByText(/api\/ must not import db\//)).not.toBeInTheDocument();
    fireEvent.click(label);
    expect(screen.getByText((_, el) => el?.tagName === "PRE" && el.textContent === SPECS_TEXT)).toBeInTheDocument();
  });

  it("falls back to specs_read for traces without project_context and shows plain paths without a repo", () => {
    const { project_context: _pc, ...old } = CONTEXT_TRACE;
    const { specs_tokens: _st, ...oldAssembly } = old.prompt_assembly;
    renderBody({ ...old, prompt_assembly: oldAssembly }, null);
    expect(screen.getByText("docs/arch.md")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "docs/arch.md" })).not.toBeInTheDocument();
    expect(screen.queryByText("read")).not.toBeInTheDocument();
    expect(screen.getByText("Project context — attached specs (untrusted)")).toBeInTheDocument();
  });
});

describe("TraceBody — skills in the prompt assembly", () => {
  it("shows the skills' token cost and each skill used, in prompt order", () => {
    renderBody(TRACE);
    expect(screen.getByText("Skills (dynamic) · 1,234 tokens")).toBeInTheDocument();
    const used = screen.getByTestId("trace-skills-used");
    const rows = within(used).getAllByRole("listitem");
    expect(rows.map((r) => r.textContent)).toEqual([
      "test-branch-coveragev2800 tokens",
      "test-corner-casesv1434 tokens",
    ]);
  });

  it("keeps the plain Skills block for traces written before skills_tokens existed", () => {
    const { skills_tokens: _t, skills_used: _u, ...old } = TRACE.prompt_assembly;
    renderBody({ ...TRACE, prompt_assembly: old });
    expect(screen.getByText("Skills (dynamic)")).toBeInTheDocument();
    expect(screen.queryByTestId("trace-skills-used")).not.toBeInTheDocument();
  });
});
