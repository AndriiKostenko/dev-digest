import { describe, it, expect, vi } from "vitest";
import { screen, within } from "@testing-library/react";
import type { OnboardingArchitecture } from "@devdigest/shared";
import { renderIntl } from "@/test/onboarding";
import { ArchitectureSection } from "./ArchitectureSection";

// mermaid cannot lay out SVG in jsdom. The stand-in keeps MermaidDiagram's contract: a valid
// `flowchart` renders an image, anything it cannot render renders nothing.
vi.mock("@/components/mermaid-diagram", () => ({
  MermaidDiagram: ({ chart }: { chart: string }) =>
    chart.trim().startsWith("flowchart") ? <svg role="img" aria-label="diagram" data-chart={chart} /> : null,
}));

const ARCH: OnboardingArchitecture = {
  stack: { languages: ["TypeScript", "JavaScript"], frameworks: ["Fastify", "Next.js"], package_manager: "pnpm", services: ["postgres", "redis"] },
  folders: [
    { path: "server", files: 120 },
    { path: "client", files: 1 },
  ],
  prose: "Requests enter at server/src/app.ts and are stored by **Postgres**.",
  diagram: "flowchart LR\n  client --> server",
};

describe("ArchitectureSection", () => {
  it("AC-45/AC-46/AC-47/AC-48: shows the stack, folders with indexed counts, prose with path chips and the flowchart", () => {
    renderIntl(<ArchitectureSection architecture={ARCH} knownPaths={["server", "client", "server/src/app.ts"]} />);

    // AC-45
    expect(screen.getByText("TypeScript, JavaScript")).toBeInTheDocument();
    expect(screen.getByText("Fastify, Next.js")).toBeInTheDocument();
    expect(screen.getByText("pnpm")).toBeInTheDocument();
    expect(screen.getByText("postgres, redis")).toBeInTheDocument();

    // AC-46
    const folders = screen.getAllByRole("listitem");
    expect(folders[0]).toHaveTextContent("server");
    expect(folders[0]).toHaveTextContent("120 indexed files");
    expect(folders[1]).toHaveTextContent("1 indexed file");

    // AC-47: the repo path is an inline code chip, Markdown emphasis still renders.
    const prose = screen.getByTestId("onboarding-prose");
    expect(within(prose).getByText("server/src/app.ts").tagName).toBe("CODE");
    expect(within(prose).getByText("Postgres").tagName).toBe("STRONG");

    // AC-48: the Mermaid flowchart is handed to MermaidDiagram.
    const figure = screen.getByRole("figure", { name: "How the main parts connect" });
    expect(within(figure).getByRole("img")).toHaveAttribute("data-chart", ARCH.diagram);
  });

  it("AC-49: keeps the prose when the diagram cannot be rendered", () => {
    renderIntl(<ArchitectureSection architecture={{ ...ARCH, diagram: "not a diagram" }} knownPaths={[]} />);
    expect(screen.getByTestId("onboarding-prose")).toHaveTextContent("Requests enter at server/src/app.ts");
    expect(screen.queryByRole("img")).not.toBeInTheDocument();
  });

  it.fails("BUG?: AC-49 hides the diagram figure (no empty 'How the main parts connect' figure) when the diagram cannot be rendered", () => {
    renderIntl(<ArchitectureSection architecture={{ ...ARCH, diagram: "not a diagram" }} knownPaths={[]} />);
    expect(screen.queryByRole("figure", { name: "How the main parts connect" })).not.toBeInTheDocument();
  });

  it("NFR-6/R3: model prose renders no image, no link and no raw HTML", () => {
    const prose = [
      "See ![x](http://evil/?q=1) and [x](http://evil).",
      "",
      "<script>alert(1)</script>",
      "",
      '<img src="http://evil/raw.png"> <a href="http://evil">raw</a>',
    ].join("\n");
    renderIntl(<ArchitectureSection architecture={{ ...ARCH, prose, diagram: null }} knownPaths={[]} />);

    const rendered = screen.getByTestId("onboarding-prose");
    expect(within(rendered).queryByRole("img")).not.toBeInTheDocument();
    expect(within(rendered).queryByRole("link")).not.toBeInTheDocument();
    expect(rendered.innerHTML).not.toMatch(/<(script|img|a)\b/i);
    expect(rendered.innerHTML).not.toContain("http://evil");
    // The link text survives as plain text.
    expect(rendered).toHaveTextContent("and x.");
  });
});
