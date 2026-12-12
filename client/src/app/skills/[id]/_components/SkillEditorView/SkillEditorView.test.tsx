import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { Skill } from "@devdigest/shared";
import skillsMessages from "../../../../../../messages/en/skills.json";
import contextMessages from "../../../../../../messages/en/context.json";
import { ApiError } from "@/lib/api";
import { ToastProvider } from "@/lib/toast";

// The shell needs the router, repo context and theme: render only the breadcrumb and the children.
vi.mock("@/components/app-shell", () => ({
  AppShell: ({ crumb, children }: { crumb: { label: string; href?: string }[]; children: React.ReactNode }) => (
    <>
      <nav aria-label="breadcrumb">
        {crumb.map((c) => (c.href ? <a key={c.label} href={c.href}>{c.label}</a> : <span key={c.label}>{c.label}</span>))}
      </nav>
      {children}
    </>
  ),
}));

const nav = vi.hoisted(() => ({
  push: vi.fn(),
  replace: vi.fn(),
  id: "s1",
  search: new URLSearchParams(),
}));
vi.mock("next/navigation", () => ({
  useParams: () => ({ id: nav.id }),
  useSearchParams: () => nav.search,
  useRouter: () => ({ push: nav.push, replace: nav.replace }),
}));

interface QueryState<T> {
  data?: T;
  isLoading: boolean;
  isError: boolean;
  error: Error | null;
  refetch: () => void;
}
const ok = <T,>(data: T): QueryState<T> => ({ data, isLoading: false, isError: false, error: null, refetch: vi.fn() });
const loading = <T,>(): QueryState<T> => ({ isLoading: true, isError: false, error: null, refetch: vi.fn() });
const failed = <T,>(error: Error): QueryState<T> => ({ isLoading: false, isError: true, error, refetch: vi.fn() });

const q = vi.hoisted(() => ({
  skills: null as unknown,
  skill: null as unknown,
  skillIds: [] as (string | null | undefined)[],
  updates: [] as unknown[],
  deleted: [] as string[],
}));

// NFR-2: the view reads only the skill, the skills list and the skill's context (documents + attachments).
vi.mock("@/lib/hooks/skills", () => ({
  useSkills: () => q.skills,
  useSkill: (id: string | null | undefined) => {
    q.skillIds.push(id);
    return q.skill;
  },
  useUpdateSkill: () => ({
    mutate: (v: unknown) => q.updates.push(v),
    mutateAsync: vi.fn(),
    isPending: false,
    error: null,
  }),
  // A delete that succeeds at once.
  useDeleteSkill: () => ({
    mutate: (id: string, opts?: { onSuccess?: () => void }) => {
      q.deleted.push(id);
      opts?.onSuccess?.();
    },
    isPending: false,
  }),
}));
vi.mock("@/lib/hooks/project-context", () => ({
  useContextDocuments: () => ({ data: { files: [] }, isLoading: false, isError: false, error: null, refetch: vi.fn() }),
  useSkillContext: () => ({ data: { paths: [] }, isLoading: false, isError: false, error: null, refetch: vi.fn() }),
  useSetSkillContext: () => ({ mutate: vi.fn(), isPending: false }),
  useContextDocument: () => ({ data: undefined, isLoading: false, isError: false, error: null }),
}));
vi.mock("@/lib/repo-context", () => ({ useActiveRepo: () => ({ repoId: "r1" }) }));

import { SkillEditorView } from "./SkillEditorView";

const skill = (over: Partial<Skill>): Skill => ({
  id: "s1",
  name: "test-branch-coverage",
  description: "Every new branch needs a test.",
  type: "rubric",
  source: "manual",
  body: "# Branch coverage",
  enabled: true,
  version: 4,
  agent_count: 1,
  ...over,
});
const SKILLS: Skill[] = [skill({}), skill({ id: "s2", name: "mocking-discipline", version: 1 })];

const fetchSpy = vi.fn();

beforeEach(() => {
  nav.id = "s1";
  nav.search = new URLSearchParams();
  q.skills = ok(SKILLS);
  q.skill = ok(SKILLS[0]);
  q.skillIds = [];
  q.updates = [];
  q.deleted = [];
  vi.stubGlobal("fetch", fetchSpy);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  nav.push.mockReset();
  nav.replace.mockReset();
  fetchSpy.mockReset();
});

const tree = () => (
  <NextIntlClientProvider locale="en" timeZone="UTC" messages={{ skills: skillsMessages, context: contextMessages }}>
    <ToastProvider>
      <SkillEditorView />
    </ToastProvider>
  </NextIntlClientProvider>
);

/** Renders the view; `rerender` re-reads the mocked route (nav.id, nav.search) as a URL change would. */
function renderView(tab?: string) {
  if (tab !== undefined) nav.search = new URLSearchParams({ tab });
  const { rerender } = render(tree());
  return { rerender: () => rerender(tree()) };
}

// A card is a button whose accessible name starts with the skill name.
const CARD_NAME = new RegExp(`^(${SKILLS.map((sk) => sk.name).join("|")})`);
const cards = () => screen.getAllByRole("button", { name: CARD_NAME });
const card = (name: string) => screen.getByRole("button", { name: new RegExp(`^${name}`) });

describe("SkillEditorView", () => {
  it("shows the list with the path's skill selected, its panel on Config, and the breadcrumb", () => {
    renderView("stats");
    expect(cards()).toHaveLength(2);
    expect(card("test-branch-coverage")).toHaveAttribute("aria-pressed", "true");
    expect(card("mocking-discipline")).toHaveAttribute("aria-pressed", "false");

    expect(screen.getByRole("heading", { name: "test-branch-coverage" })).toBeInTheDocument();
    expect(within(screen.getByTestId("skill-panel")).getByText("v4")).toBeInTheDocument();
    // An unknown ?tab= opens Config.
    expect(screen.getByTestId("skill-config")).toBeInTheDocument();
    expect(screen.getByLabelText("Name")).toHaveValue("test-branch-coverage");

    expect(screen.getByRole("link", { name: "Skills" })).toHaveAttribute("href", "/skills");
    expect(screen.getByText("Skills Lab")).toBeInTheDocument();
    // NFR-2: only the mocked hooks are used, nothing reaches the network.
    expect(q.skillIds.every((id) => id === "s1")).toBe(true);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("opens Context from ?tab=context, keeps the tab on a skill click and replaces the tab on a tab click", () => {
    renderView("context");
    expect(screen.getByRole("heading", { name: "Project context to use" })).toBeInTheDocument();
    expect(screen.queryByTestId("skill-config")).not.toBeInTheDocument();

    fireEvent.click(card("mocking-discipline"));
    expect(nav.push).toHaveBeenCalledWith("/skills/s2?tab=context");

    fireEvent.click(screen.getByRole("button", { name: "Config" }));
    expect(nav.replace).toHaveBeenCalledWith("/skills/s1?tab=config");
    expect(nav.push).toHaveBeenCalledTimes(1);

    // Clicking the open skill or the open tab does nothing.
    fireEvent.click(card("test-branch-coverage"));
    fireEvent.click(screen.getByRole("button", { name: "Context" }));
    expect(nav.push).toHaveBeenCalledTimes(1);
    expect(nav.replace).toHaveBeenCalledTimes(1);
  });

  it("asks before leaving unsaved Config edits: Cancel keeps them, confirm navigates", () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    renderView("config");
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "renamed-skill" } });

    fireEvent.click(card("mocking-discipline"));
    expect(confirm).toHaveBeenCalledWith("Discard unsaved changes?");
    fireEvent.click(screen.getByRole("button", { name: "Context" }));
    expect(confirm).toHaveBeenCalledTimes(2);
    expect(nav.push).not.toHaveBeenCalled();
    expect(nav.replace).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Name")).toHaveValue("renamed-skill");

    confirm.mockReturnValue(true);
    fireEvent.click(card("mocking-discipline"));
    expect(confirm).toHaveBeenCalledTimes(3);
    expect(nav.push).toHaveBeenCalledWith("/skills/s2?tab=config");

    // The edits were discarded, so the next switch does not ask again.
    fireEvent.click(screen.getByRole("button", { name: "Context" }));
    expect(confirm).toHaveBeenCalledTimes(3);
    expect(nav.replace).toHaveBeenCalledWith("/skills/s1?tab=context");
  });

  it("does not ask after the route changed skill or tab without the guard (Back/Forward)", () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    const { rerender } = renderView("config");
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "renamed-skill" } });

    // Back/Forward to skill B: the path changes without the view's handlers.
    nav.id = "s2";
    q.skill = ok(SKILLS[1]);
    rerender();
    expect(screen.getByLabelText("Name")).toHaveValue("mocking-discipline");
    fireEvent.click(screen.getByRole("button", { name: "Context" }));
    expect(confirm).not.toHaveBeenCalled();
    expect(nav.replace).toHaveBeenCalledWith("/skills/s2?tab=context");

    // Same for ?tab=: edits on Config, then Back to Context and forward to Config again.
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "renamed-again" } });
    nav.search = new URLSearchParams({ tab: "context" });
    rerender();
    nav.search = new URLSearchParams({ tab: "config" });
    rerender();
    fireEvent.click(card("test-branch-coverage"));
    expect(confirm).not.toHaveBeenCalled();
    expect(nav.push).toHaveBeenCalledWith("/skills/s1?tab=config");
  });

  it("does not ask when the Config tab has no edits", () => {
    const confirm = vi.spyOn(window, "confirm");
    renderView();
    fireEvent.click(card("mocking-discipline"));
    expect(confirm).not.toHaveBeenCalled();
    expect(nav.push).toHaveBeenCalledWith("/skills/s2?tab=config");
  });

  it("flips a skill's enabled switch from the list without opening it, like the agent list", () => {
    renderView();
    fireEvent.click(screen.getByRole("switch", { name: "Enable mocking-discipline for all agents" }));
    expect(q.updates).toEqual([{ id: "s2", patch: { enabled: false } }]);
    expect(nav.push).not.toHaveBeenCalled();
  });

  it("deletes a skill from the list after confirmation; deleting the open skill returns to /skills", async () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
    renderView();
    fireEvent.click(screen.getByRole("button", { name: "Delete mocking-discipline" }));
    expect(q.deleted).toEqual(["s2"]);
    expect(nav.push).not.toHaveBeenCalled();
    expect(await screen.findByText('Skill "mocking-discipline" deleted.')).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Delete test-branch-coverage" }));
    expect(confirm).toHaveBeenCalledTimes(2);
    expect(q.deleted).toEqual(["s2", "s1"]);
    expect(nav.push).toHaveBeenCalledWith("/skills");
  });

  it("deletes nothing when the delete confirmation is cancelled", () => {
    vi.spyOn(window, "confirm").mockReturnValue(false);
    renderView();
    fireEvent.click(screen.getByRole("button", { name: "Delete test-branch-coverage" }));
    expect(q.deleted).toEqual([]);
    expect(nav.push).not.toHaveBeenCalled();
  });

  it("shows skeletons while the list and the skill load", () => {
    q.skills = loading();
    q.skill = loading();
    renderView();
    expect(screen.getByTestId("skill-list-skeleton")).toBeInTheDocument();
    expect(screen.getByTestId("skill-panel-skeleton")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: CARD_NAME })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Config" })).not.toBeInTheDocument();
  });

  it("shows Skill not found with a link back to /skills on a 404", () => {
    q.skill = failed(new ApiError("Skill not found", 404, "not_found"));
    renderView();
    expect(screen.getByText("Skill not found")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "← All skills" })).toHaveAttribute("href", "/skills");
    expect(screen.queryByRole("button", { name: "Retry" })).not.toBeInTheDocument();
    // The list stays usable.
    expect(cards()).toHaveLength(2);
  });

  it("shows the error and a retry button when loading the skill fails otherwise", () => {
    const state = failed<Skill>(new ApiError("Database unavailable", 500));
    q.skill = state;
    renderView();
    expect(screen.getByText("Could not load this skill.")).toBeInTheDocument();
    expect(screen.getByText("Database unavailable")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(state.refetch).toHaveBeenCalledTimes(1);
  });

  it("shows a list error with retry while the editor panel stays usable", () => {
    const state = failed<Skill[]>(new Error("boom"));
    q.skills = state;
    renderView();
    expect(screen.getByText("Could not load skills.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(state.refetch).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("heading", { name: "test-branch-coverage" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Config" })).toBeInTheDocument();
  });
});
