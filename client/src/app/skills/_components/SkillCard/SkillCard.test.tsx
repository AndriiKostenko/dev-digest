import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { Skill } from "@devdigest/shared";
import messages from "../../../../../messages/en/skills.json";
import { SkillCard } from "./SkillCard";

afterEach(cleanup);

const SKILL: Skill = {
  id: "s1",
  name: "test-branch-coverage",
  description: "Every new branch, early return and catch needs a test.",
  type: "rubric",
  source: "manual",
  body: "# Rule",
  enabled: true,
  version: 3,
  agent_count: 2,
};

function renderCard(props: Partial<React.ComponentProps<typeof SkillCard>> = {}) {
  const onOpen = vi.fn();
  const onToggle = vi.fn();
  render(
    <NextIntlClientProvider locale="en" messages={{ skills: messages }}>
      <SkillCard skill={SKILL} onOpen={onOpen} onToggle={onToggle} {...props} />
    </NextIntlClientProvider>,
  );
  return { onOpen, onToggle };
}

describe("SkillCard", () => {
  it("shows the name, type, description, version and agent count", () => {
    renderCard();
    expect(screen.getByText("test-branch-coverage")).toBeInTheDocument();
    expect(screen.getByText("rubric")).toBeInTheDocument();
    expect(screen.getByText(SKILL.description)).toBeInTheDocument();
    expect(screen.getByText("v3")).toBeInTheDocument();
    expect(screen.getByText("2 agents")).toBeInTheDocument();
  });

  it("opens the editor on click and on Enter", () => {
    const { onOpen } = renderCard();
    const card = screen.getByRole("button", { name: /^test-branch-coverage/ });
    fireEvent.click(card);
    fireEvent.keyDown(card, { key: "Enter" });
    expect(onOpen).toHaveBeenCalledTimes(2);
  });

  it("calls onDelete from the trash button without opening the editor, and disables it while deleting", () => {
    const onDelete = vi.fn();
    const { onOpen } = renderCard({ onDelete });
    const trash = screen.getByRole("button", { name: "Delete test-branch-coverage" });
    fireEvent.click(trash);
    fireEvent.keyDown(trash, { key: "Enter" });
    expect(onDelete).toHaveBeenCalledTimes(1);
    expect(onOpen).not.toHaveBeenCalled();

    cleanup();
    renderCard({ onDelete, deleting: true });
    expect(screen.getByRole("button", { name: "Delete test-branch-coverage" })).toBeDisabled();
  });

  it("has no trash button without onDelete", () => {
    renderCard();
    expect(screen.queryByRole("button", { name: /^Delete/ })).not.toBeInTheDocument();
  });

  it("flips the global switch without opening the editor", () => {
    const { onOpen, onToggle } = renderCard();
    fireEvent.click(screen.getByRole("switch", { name: "Enable test-branch-coverage for all agents" }));
    expect(onToggle).toHaveBeenCalledWith(false);
    expect(onOpen).not.toHaveBeenCalled();
  });

  it("marks an imported skill and shows a disabled one as off", () => {
    renderCard({ skill: { ...SKILL, source: "imported_file", enabled: false, agent_count: 0 } });
    expect(screen.getByText("Imported")).toBeInTheDocument();
    expect(screen.getByText("not attached")).toBeInTheDocument();
    expect(screen.getByRole("switch")).toHaveAttribute("aria-checked", "false");
  });

  it("labels a skill built from conventions as Extracted", () => {
    renderCard({ skill: { ...SKILL, type: "convention", source: "extracted" } });
    expect(screen.getByText("Extracted")).toBeInTheDocument();
  });

  it("shows no source badge for a manual skill", () => {
    renderCard();
    expect(screen.queryByText("Manual")).not.toBeInTheDocument();
    expect(screen.queryByText("Imported")).not.toBeInTheDocument();
  });
});
