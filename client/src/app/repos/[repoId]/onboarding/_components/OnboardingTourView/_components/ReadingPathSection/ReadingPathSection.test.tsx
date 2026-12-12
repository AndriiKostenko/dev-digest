import { describe, it, expect } from "vitest";
import { screen } from "@testing-library/react";
import { renderIntl } from "@/test/onboarding";
import { ReadingPathSection } from "./ReadingPathSection";

describe("ReadingPathSection", () => {
  it("AC-60/AC-61: each step has a numbered badge, the path and a reason, or 'Imported by N indexed files'", () => {
    renderIntl(
      <ReadingPathSection
        steps={[
          { path: "src/types.ts", importers: 30, reason: "Shared domain types" },
          { path: "src/db.ts", importers: 4, reason: null },
        ]}
        indexReasons={[]}
      />,
    );
    const steps = screen.getAllByRole("listitem");
    expect(steps).toHaveLength(2);
    expect(steps[0]).toHaveTextContent(/^1src\/types\.tsShared domain types$/);
    expect(steps[1]).toHaveTextContent(/^2src\/db\.tsImported by 4 indexed files$/);
    expect(screen.queryByText("Reading path needs a JS/TS index")).not.toBeInTheDocument();
  });

  it("AC-62: with no ranked files shows 'Reading path needs a JS/TS index' and the index reason", () => {
    renderIntl(<ReadingPathSection steps={[]} indexReasons={["No JS/TS source files are indexed"]} />);
    expect(screen.getByText("Reading path needs a JS/TS index")).toBeInTheDocument();
    expect(screen.getByText("No JS/TS source files are indexed")).toBeInTheDocument();
    expect(screen.queryByRole("listitem")).not.toBeInTheDocument();
  });
});
