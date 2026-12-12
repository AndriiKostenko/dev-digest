import { describe, it, expect, vi, afterEach } from "vitest";
import { fireEvent, screen } from "@testing-library/react";
import { renderIntl, stubClipboard } from "@/test/onboarding";
import { TourHeader, type TourHeaderProps } from "./TourHeader";

const props = (over: Partial<TourHeaderProps> = {}): TourHeaderProps => ({
  repoName: "payments-api",
  coverage: "Indexed 5,000 of 12,450 JS/TS source files",
  generatedAt: "2026-12-12T08:00:00.000Z", // two hours before NOW
  stored: true,
  generating: false,
  canGenerate: true,
  onGenerate: vi.fn(),
  ...over,
});

let clipboard: ReturnType<typeof stubClipboard> | null = null;
afterEach(() => {
  clipboard?.restore();
  clipboard = null;
});

describe("TourHeader", () => {
  it("AC-6/AC-38: 'Onboarding for <repo>' in mono, and 'Generated <relative time>' with the exact time on hover", () => {
    renderIntl(<TourHeader {...props()} />);
    const h1 = screen.getByRole("heading", { level: 1 });
    expect(h1).toHaveTextContent("Onboarding for payments-api");
    expect(screen.getByText("payments-api")).toHaveClass("mono");

    const generated = screen.getByText("Generated 2 hours ago");
    expect(generated).toHaveAttribute("title", expect.stringMatching(/Dec 12, 2026.*8:00:00\sAM/));
    expect(screen.getByText("Indexed 5,000 of 12,450 JS/TS source files")).toBeInTheDocument();
  });

  it("AC-16: with no stored tour the action reads 'Generate' and pressing it generates", () => {
    const onGenerate = vi.fn();
    renderIntl(<TourHeader {...props({ stored: false, generatedAt: null, onGenerate })} />);
    fireEvent.click(screen.getByRole("button", { name: "Generate" }));
    expect(onGenerate).toHaveBeenCalledTimes(1);
  });

  it("AC-16: a stored tour offers 'Regenerate'", () => {
    const onGenerate = vi.fn();
    renderIntl(<TourHeader {...props({ stored: true, onGenerate })} />);
    fireEvent.click(screen.getByRole("button", { name: "Regenerate" }));
    expect(onGenerate).toHaveBeenCalledTimes(1);
  });

  it("AC-22: while generating, the action is disabled and reads 'Generating…'", () => {
    renderIntl(<TourHeader {...props({ generating: true })} />);
    expect(screen.getByRole("button", { name: "Generating…" })).toBeDisabled();
    expect(screen.queryByRole("button", { name: "Regenerate" })).not.toBeInTheDocument();
  });

  it("AC-42: without a clone Generate/Regenerate is disabled", () => {
    const onGenerate = vi.fn();
    renderIntl(<TourHeader {...props({ canGenerate: false, onGenerate })} />);
    expect(screen.getByRole("button", { name: "Regenerate" })).toBeDisabled();
  });

  it("AC-67: Share link copies this page's URL and shows the toast 'Link copied'", async () => {
    clipboard = stubClipboard();
    renderIntl(<TourHeader {...props()} />);
    fireEvent.click(screen.getByRole("button", { name: "Share link" }));
    expect(await screen.findByText("Link copied")).toBeInTheDocument();
    expect(clipboard.writeText).toHaveBeenCalledWith(window.location.href);
  });
});
