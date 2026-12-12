import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { Skill } from "@devdigest/shared";
import skillsMessages from "../../../../../../../../messages/en/skills.json";
import contextMessages from "../../../../../../../../messages/en/context.json";
import { mockFetch } from "@/test/fetch-mock";
import { ToastProvider } from "@/lib/toast";
import type { SkillTab } from "@/app/skills/[id]/_components/SkillEditorView/constants";
import { SkillPanel } from "./SkillPanel";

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
  version: 3,
};

function renderPanel(props: { skill?: Skill; loading?: boolean; tab?: SkillTab }) {
  mockFetch({
    "GET /repos/r1/context": () => ({ body: { files: [], truncated: false, globs: [] } }),
    "GET /skills/sk1/context": () => ({ body: { paths: [] } }),
  });
  const onTab = vi.fn();
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <NextIntlClientProvider locale="en" messages={{ skills: skillsMessages, context: contextMessages }}>
        <ToastProvider>
          <SkillPanel
            skill={props.skill}
            loading={props.loading ?? false}
            tab={props.tab ?? "config"}
            onTab={onTab}
            onDirtyChange={vi.fn()}
          />
        </ToastProvider>
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
  return { onTab };
}

describe("SkillPanel", () => {
  it("shows the name, the version badge and exactly the Config and Context tabs, and reports tab clicks", () => {
    const { onTab } = renderPanel({ skill: SKILL });
    const heading = screen.getByRole("heading", { name: "layering-rules" });
    expect(heading).toHaveAttribute("title", "layering-rules");
    expect(screen.getByText("v3")).toBeInTheDocument();

    const tabBar = screen.getByRole("button", { name: "Config" }).parentElement!;
    expect(within(tabBar).getAllByRole("button").map((b) => b.textContent)).toEqual(["Config", "Context"]);
    // Config is the open tab: the skill form is shown.
    expect(screen.getByTestId("skill-config")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Context" }));
    expect(onTab).toHaveBeenCalledWith("context");
  });

  it("shows the Context tab when it is the selected tab", async () => {
    renderPanel({ skill: SKILL, tab: "context" });
    expect(screen.getByRole("heading", { name: "Project context to use" })).toBeInTheDocument();
    expect(await screen.findByText("Serializes as")).toBeInTheDocument();
    expect(screen.queryByTestId("skill-config")).not.toBeInTheDocument();
  });

  it("shows a skeleton instead of the header and tabs while the skill loads", () => {
    renderPanel({ loading: true });
    expect(screen.getByTestId("skill-panel-skeleton")).toBeInTheDocument();
    expect(screen.queryByRole("heading")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Config" })).not.toBeInTheDocument();
  });
});
