import { describe, it, expect, afterEach } from "vitest";
import { fireEvent, screen, within } from "@testing-library/react";
import { renderIntl, stubClipboard } from "@/test/onboarding";
import { RunStepsSection } from "./RunStepsSection";

let clipboard: ReturnType<typeof stubClipboard> | null = null;
afterEach(() => {
  clipboard?.restore();
  clipboard = null;
});

describe("RunStepsSection", () => {
  it("AC-54/AC-56/R2/NFR-4: numbered steps; copy copies only the command, without its note, and shows Copied", async () => {
    clipboard = stubClipboard();
    renderIntl(
      <RunStepsSection
        steps={[
          { id: "install", command: "pnpm install", note: "Installs dependencies" },
          { id: "env", command: "cp .env.example .env", note: null },
          { id: "dev", command: "pnpm dev", note: "Starts the API on :3001" },
        ]}
      />,
    );

    const steps = within(screen.getByRole("list")).getAllByRole("listitem");
    expect(steps).toHaveLength(3);
    expect(steps[0]).toHaveTextContent("pnpm install");
    expect(steps[0]).toHaveTextContent("Installs dependencies");
    expect(steps[2]).toHaveTextContent("pnpm dev");

    fireEvent.click(screen.getByRole("button", { name: "Copy command: pnpm dev" }));
    expect(await within(steps[2]!).findByRole("button", { name: "Copied" })).toBeInTheDocument();
    expect(clipboard.writeText).toHaveBeenCalledTimes(1);
    expect(clipboard.writeText).toHaveBeenCalledWith("pnpm dev");
    // Only the pressed button changes.
    expect(within(steps[0]!).getByRole("button", { name: "Copy command: pnpm install" })).toBeInTheDocument();
  });

  it("AC-57: with no run steps shows 'No run scripts found in this repository'", () => {
    renderIntl(<RunStepsSection steps={[]} />);
    expect(screen.getByText("No run scripts found in this repository")).toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });
});
