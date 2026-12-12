import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { fireEvent, screen, within } from "@testing-library/react";
import type { OnboardingState } from "@devdigest/shared";
import { makeState, makeTour, renderIntl } from "@/test/onboarding";

// The shell needs the router, repo context and theme. The stand-in renders the breadcrumb it is
// given, so the page's crumb (AC-5) is visible, and the children as the full page (AC-2).
vi.mock("@/components/app-shell", () => ({
  AppShell: ({ children, crumb }: { children: React.ReactNode; crumb?: { label: string; href?: string }[] }) => (
    <>
      <nav aria-label="Breadcrumb">
        {crumb?.map((c) => (c.href ? <a key={c.label} href={c.href}>{c.label}</a> : <span key={c.label}>{c.label}</span>))}
      </nav>
      <main>{children}</main>
    </>
  ),
}));
vi.mock("next/navigation", () => ({ useParams: () => ({ repoId: "r1" }) }));
vi.mock("@/lib/repo-context", () => ({
  useActiveRepo: () => ({ activeRepo: { id: "r1", name: "payments-api", full_name: "acme/payments-api" } }),
  useRepoNotFound: () => false,
}));
vi.mock("@/components/mermaid-diagram", () => ({ MermaidDiagram: () => null }));

const h = vi.hoisted(() => ({
  query: {} as Record<string, unknown>,
  generate: {} as Record<string, unknown>,
  resync: {} as Record<string, unknown>,
}));
vi.mock("@/lib/hooks/onboarding", () => ({
  useOnboarding: () => h.query,
  useGenerateOnboarding: () => h.generate,
  useResyncOnboarding: () => h.resync,
}));

import { OnboardingTourView } from "./OnboardingTourView";

const loaded = (data: OnboardingState) => ({ data, isLoading: false, isError: false, error: null, refetch: vi.fn() });
/** The `ApiError` a failed generate leaves on the mutation. */
const apiError = (message: string, details?: unknown) => Object.assign(new Error(message), { status: 502, details });

beforeEach(() => {
  h.query = loaded(makeState());
  h.generate = { mutate: vi.fn(), isPending: false, error: null };
  h.resync = { resync: vi.fn(), isPending: false };
});
afterEach(() => {
  vi.unstubAllGlobals();
});

const sectionsNav = () => screen.queryByRole("navigation", { name: "On this page" });
/** The status banner (role="status") whose text includes `text`. */
const statusWith = (text: string) => {
  const found = screen.getAllByRole("status").find((el) => el.textContent?.includes(text));
  if (!found) throw new Error(`no status banner with "${text}"`);
  return found;
};

describe("OnboardingTourView", () => {
  it("AC-2/AC-5/AC-7/AC-10/AC-35/AC-37: renders the tour as a full page with breadcrumb, anchors and five expanded cards", () => {
    renderIntl(<OnboardingTourView />);

    // AC-5
    const crumb = screen.getByRole("navigation", { name: "Breadcrumb" });
    expect(within(crumb).getByRole("link", { name: "acme/payments-api" })).toHaveAttribute("href", "/repos/r1/pulls");
    expect(crumb).toHaveTextContent("acme/payments-apiOnboarding Tour");
    // AC-2: a page in the shell, not a dialog.
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(within(screen.getByRole("main")).getByRole("heading", { level: 1 })).toHaveTextContent(
      "Onboarding for payments-api",
    );
    // AC-35
    expect(screen.getByText("Indexed 5,000 of 12,450 JS/TS source files")).toBeInTheDocument();

    // AC-7: five sections, in order.
    const SECTIONS = ["Architecture overview", "Critical paths", "How to run locally", "Guided reading path", "First tasks"];
    const anchors = within(sectionsNav()!).getAllByRole("link");
    expect(anchors.map((a) => a.textContent)).toEqual(SECTIONS);
    // AC-10: each is a card with a header button, expanded on load; the anchor targets the card.
    const headers = SECTIONS.map((name) => screen.getByRole("button", { name }));
    headers.forEach((b) => expect(b).toHaveAttribute("aria-expanded", "true"));
    const regions = screen.getAllByRole("region");
    expect(regions.map((r) => `#${r.id}`)).toEqual(anchors.map((a) => a.getAttribute("href")));

    // AC-37: the ranking note sits with the reading path.
    const reading = screen.getByRole("region", { name: "Guided reading path" });
    expect(within(reading).getByText("Ranked by import graph; recent churn unavailable")).toBeInTheDocument();

    // A fresh complete tour has no status banner.
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.queryByText("Partial tour")).not.toBeInTheDocument();
  });

  it("AC-8 (unit part): clicking an 'On this page' entry scrolls its card into view", () => {
    const scrollIntoView = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoView;
    try {
      renderIntl(<OnboardingTourView />);
      fireEvent.click(within(sectionsNav()!).getByRole("link", { name: "First tasks" }));
      expect(scrollIntoView).toHaveBeenCalledTimes(1);
      expect(scrollIntoView.mock.contexts[0]).toBe(screen.getByRole("region", { name: "First tasks" }));
    } finally {
      delete (Element.prototype as Partial<Element>).scrollIntoView;
    }
  });

  it("AC-36: a partial tour shows a banner that names every reason in words", () => {
    h.query = loaded(
      makeState({
        tour: makeTour({ status: "partial", reasons: ["bounded", "index_not_full"] }),
      }),
    );
    renderIntl(<OnboardingTourView />);
    const banner = statusWith("Partial tour");
    expect(within(banner).getByText("Partial: 5,000 of 12,450 JS/TS files indexed")).toBeInTheDocument();
    expect(within(banner).getByText("The index is not complete")).toBeInTheDocument();
  });

  it("AC-16: the header action generates the tour; AC-64: a skeleton's first-tasks card offers Generate too", () => {
    h.query = loaded(makeState({ stored: false, tour: makeTour({ status: "skeleton", generated_at: null }) }));
    renderIntl(<OnboardingTourView />);
    const tasks = screen.getByRole("region", { name: "First tasks" });
    expect(within(tasks).getByText("First tasks need a generated tour")).toBeInTheDocument();

    const generateButtons = screen.getAllByRole("button", { name: "Generate" });
    expect(generateButtons).toHaveLength(2);
    generateButtons.forEach((b) => fireEvent.click(b));
    expect(h.generate.mutate).toHaveBeenCalledTimes(2);
  });

  it("AC-22/AC-70: while a generation runs the stored tour stays on screen and Regenerate reads 'Generating…', disabled", () => {
    h.generate = { mutate: vi.fn(), isPending: true, error: null };
    renderIntl(<OnboardingTourView />);
    expect(screen.getByRole("button", { name: "Generating…" })).toBeDisabled();
    expect(screen.queryByRole("button", { name: "Regenerate" })).not.toBeInTheDocument();
    expect(within(screen.getByRole("region", { name: "Critical paths" })).getByText("src/server.ts")).toBeInTheDocument();
  });

  it("AC-24: with nothing stored, a failed generation shows the skeleton from the error with 'Model unavailable: showing facts only'", () => {
    h.query = loaded(makeState({ stored: false, tour: makeTour({ status: "skeleton", generated_at: null }) }));
    const unavailable = makeTour({
      status: "unavailable",
      generated_at: null,
      sections: {
        ...makeTour().sections,
        critical_paths: [{ path: "src/from-error.ts", importers: 3, reason: null }],
      },
    });
    h.generate = {
      mutate: vi.fn(),
      isPending: false,
      error: apiError("openai gpt-4o failed. Check Settings → Feature Models.", { tour: unavailable }),
    };
    renderIntl(<OnboardingTourView />);

    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent("Model unavailable: showing facts only");
    expect(alert).toHaveTextContent("openai gpt-4o failed. Check Settings → Feature Models.");
    const critical = screen.getByRole("region", { name: "Critical paths" });
    expect(within(critical).getByText("src/from-error.ts")).toBeInTheDocument();
    expect(within(critical).getByText("Imported by 3 indexed files")).toBeInTheDocument();
  });

  it("AC-71: a failed regeneration keeps the previous tour and shows an error banner with the API's message", () => {
    h.generate = {
      mutate: vi.fn(),
      isPending: false,
      error: apiError("anthropic claude-x timed out. Check Settings → Feature Models.", {
        tour: makeTour({ status: "unavailable", sections: { ...makeTour().sections, critical_paths: [] } }),
      }),
    };
    renderIntl(<OnboardingTourView />);

    expect(screen.getByRole("alert")).toHaveTextContent("anthropic claude-x timed out. Check Settings → Feature Models.");
    expect(screen.queryByText("Model unavailable: showing facts only")).not.toBeInTheDocument();
    // The previously stored tour is still the one shown.
    expect(within(screen.getByRole("region", { name: "Critical paths" })).getByText("Boots the HTTP server")).toBeInTheDocument();
    expect(screen.getByText("Generated 2 hours ago")).toBeInTheDocument();
  });

  it("AC-68/R11: shows the stale notice with Regenerate only when both commits are known and differ", () => {
    h.query = loaded(makeState({ current_indexed_commit: "def456" }));
    renderIntl(<OnboardingTourView />);
    const notice = statusWith("The index changed since this tour was generated");
    fireEvent.click(within(notice).getByRole("button", { name: "Regenerate" }));
    expect(h.generate.mutate).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["the commits match", { current_indexed_commit: "abc123" }],
    ["the index commit is unknown", { current_indexed_commit: null }],
    ["the tour commit is unknown", { tour: makeTour({ indexed_commit: null }), current_indexed_commit: "def456" }],
  ])("R11: no stale notice when %s", (_label, over) => {
    h.query = loaded(makeState(over as Partial<OnboardingState>));
    renderIntl(<OnboardingTourView />);
    expect(screen.queryByText("The index changed since this tour was generated")).not.toBeInTheDocument();
  });

  it("AC-39/AC-42: while the clone is in progress shows 'Clone in progress' instead of the sections, Generate disabled", () => {
    h.query = loaded(makeState({ clone: "cloning", stored: false }));
    renderIntl(<OnboardingTourView />);
    expect(screen.getByText("Clone in progress")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Resync" })).not.toBeInTheDocument();
    expect(sectionsNav()).not.toBeInTheDocument();
    expect(screen.queryByRole("region")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Generate" })).toBeDisabled();
  });

  it("AC-40/AC-41/AC-42: with no clone and no job shows 'Clone missing' with Resync; Regenerate disabled", () => {
    h.query = loaded(makeState({ clone: "missing" }));
    renderIntl(<OnboardingTourView />);
    expect(screen.getByText("Clone missing")).toBeInTheDocument();
    expect(sectionsNav()).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Regenerate" })).toBeDisabled();

    fireEvent.click(screen.getByRole("button", { name: "Resync" }));
    expect(h.resync.resync).toHaveBeenCalledTimes(1);
  });
});
