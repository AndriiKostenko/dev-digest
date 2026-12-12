import { describe, it, expect, vi } from "vitest";
import { fireEvent, screen } from "@testing-library/react";
import { renderIntl } from "@/test/onboarding";
import { FirstTasksSection } from "./FirstTasksSection";

describe("FirstTasksSection", () => {
  it("AC-63: lists each task with its title, description and the repo paths it touches", () => {
    renderIntl(
      <FirstTasksSection
        tasks={[
          { title: "Add a health route", description: "Return 200 from /health", paths: ["src/server.ts"] },
          { title: "Type the config", description: "Replace any in config", paths: ["src/config.ts", "src/env.ts"] },
        ]}
        skeleton={false}
        generating={false}
        onGenerate={vi.fn()}
      />,
    );
    const tasks = screen.getAllByRole("listitem");
    expect(tasks).toHaveLength(2);
    expect(tasks[0]).toHaveTextContent("Add a health route");
    expect(tasks[0]).toHaveTextContent("Return 200 from /health");
    expect(tasks[0]).toHaveTextContent("src/server.ts");
    expect(tasks[1]).toHaveTextContent("src/config.ts");
    expect(tasks[1]).toHaveTextContent("src/env.ts");
    expect(screen.queryByText("First tasks need a generated tour")).not.toBeInTheDocument();
  });

  it("AC-64: on a skeleton tour shows 'First tasks need a generated tour' with a Generate action", () => {
    const onGenerate = vi.fn();
    renderIntl(<FirstTasksSection tasks={[]} skeleton generating={false} onGenerate={onGenerate} />);
    expect(screen.getByText("First tasks need a generated tour")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Generate" }));
    expect(onGenerate).toHaveBeenCalledTimes(1);
  });
});
