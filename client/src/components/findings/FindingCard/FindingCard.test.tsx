import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, fireEvent, cleanup, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { FindingRecord } from "@devdigest/shared";
import messages from "../../../../messages/en/prReview.json";
import evalMessages from "../../../../messages/en/eval.json";
import { FindingCard } from "./FindingCard";

afterEach(cleanup);

const FINDING: FindingRecord = {
  id: "f1",
  severity: "CRITICAL",
  category: "security",
  title: "Hardcoded Stripe secret key",
  file: "src/config.ts",
  start_line: 11,
  end_line: 11,
  rationale: "A **live** Stripe key is committed in source.",
  suggestion: "Move the key to an environment variable.",
  confidence: 0.95,
  kind: "finding",
  trifecta_components: null,
  evidence: null,
  review_id: "r1",
  accepted_at: null,
  dismissed_at: null,
};

function renderWithIntl(ui: React.ReactElement) {
  return render(
    <NextIntlClientProvider locale="en" messages={{ prReview: messages, eval: evalMessages }}>
      {ui}
    </NextIntlClientProvider>,
  );
}

describe("FindingCard (smoke, both themes)", () => {
  (["dark", "light"] as const).forEach((theme) => {
    it(`renders severity + file:line + rationale in ${theme}`, () => {
      renderWithIntl(
        <div data-theme={theme}>
          <FindingCard f={FINDING} defaultExpanded onAction={() => {}} />
        </div>,
      );
      expect(screen.getByText("Hardcoded Stripe secret key")).toBeInTheDocument();
      expect(screen.getByText("src/config.ts:11")).toBeInTheDocument();
      // category label is shown alongside the severity badge
      expect(screen.getByText("security")).toBeInTheDocument();
    });
  });

  it("fires accept/dismiss actions", () => {
    const onAction = vi.fn();
    renderWithIntl(<FindingCard f={FINDING} defaultExpanded onAction={onAction} />);
    fireEvent.click(screen.getByText("Accept"));
    expect(onAction).toHaveBeenCalledWith("accept");
    fireEvent.click(screen.getByText("Dismiss"));
    expect(onAction).toHaveBeenCalledWith("dismiss");
  });

  it("shows the Out of scope chip only when the engine tagged the finding out of scope", () => {
    renderWithIntl(<FindingCard f={{ ...FINDING, scope: "out" }} />);
    const label = screen.getByText("Out of scope");
    // A label, not a control, and its hint is part of the label for screen readers.
    expect(screen.queryByRole("button", { name: /out of scope/i })).not.toBeInTheDocument();
    expect(within(label).getByText("Outside the PR's derived intent")).toBeInTheDocument();
    cleanup();

    for (const scope of ["in", null, undefined] as const) {
      renderWithIntl(<FindingCard f={{ ...FINDING, scope }} />);
      expect(screen.queryByText("Out of scope")).not.toBeInTheDocument();
      cleanup();
    }
  });
});

describe("FindingCard — Turn into eval case (SPEC-05)", () => {
  const BUTTON = { name: "Turn into eval case" };

  it("shows no button when the review has no agent (no handler)", () => {
    renderWithIntl(<FindingCard f={{ ...FINDING, accepted_at: "2026-12-20T10:00:00Z" }} defaultExpanded />);
    expect(screen.getByText("Accept")).toBeInTheDocument();
    expect(screen.queryByRole("button", BUTTON)).not.toBeInTheDocument();
  });

  it("is disabled with a described, visible hint while the finding is undecided", () => {
    const onTurn = vi.fn();
    renderWithIntl(<FindingCard f={FINDING} defaultExpanded onTurnIntoEvalCase={onTurn} />);
    const button = screen.getByRole("button", BUTTON);
    expect(button).toBeDisabled();
    expect(button).toHaveAccessibleDescription("Accept or dismiss the finding first");
    expect(screen.getByText("Accept or dismiss the finding first")).toBeVisible();
    fireEvent.click(button);
    expect(onTurn).not.toHaveBeenCalled();
  });

  it("is enabled for an accepted or a dismissed finding and calls the handler", () => {
    for (const judged of [{ accepted_at: "2026-12-20T10:00:00Z" }, { dismissed_at: "2026-12-20T10:00:00Z" }]) {
      const onTurn = vi.fn();
      renderWithIntl(<FindingCard f={{ ...FINDING, ...judged }} defaultExpanded onTurnIntoEvalCase={onTurn} />);
      const button = screen.getByRole("button", BUTTON);
      expect(button).toBeEnabled();
      expect(screen.queryByText("Accept or dismiss the finding first")).not.toBeInTheDocument();
      fireEvent.click(button);
      expect(onTurn).toHaveBeenCalledTimes(1);
      cleanup();
    }
  });
});
