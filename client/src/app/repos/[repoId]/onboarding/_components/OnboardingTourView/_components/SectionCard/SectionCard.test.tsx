import { describe, it, expect } from "vitest";
import { fireEvent, screen } from "@testing-library/react";
import { renderIntl } from "@/test/onboarding";
import { SectionCard } from "./SectionCard";

describe("SectionCard", () => {
  it("AC-10/AC-11/NFR-4: renders expanded with a titled header button that toggles the card", () => {
    renderIntl(
      <SectionCard id="onboarding-critical-paths" icon="Target" title="Critical paths">
        <p>src/server.ts</p>
      </SectionCard>,
    );

    const header = screen.getByRole("button", { name: "Critical paths" });
    expect(screen.getByRole("region", { name: "Critical paths" })).toHaveAttribute("id", "onboarding-critical-paths");
    // Expanded on page load.
    expect(header).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("src/server.ts")).toBeVisible();

    fireEvent.click(header);
    expect(header).toHaveAttribute("aria-expanded", "false");
    expect(screen.getByText("src/server.ts")).not.toBeVisible();

    fireEvent.click(header);
    expect(header).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("src/server.ts")).toBeVisible();
  });
});
