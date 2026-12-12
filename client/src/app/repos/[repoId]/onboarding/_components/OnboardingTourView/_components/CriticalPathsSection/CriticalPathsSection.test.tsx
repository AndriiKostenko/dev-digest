import { describe, it, expect } from "vitest";
import { screen, within } from "@testing-library/react";
import { renderIntl } from "@/test/onboarding";
import { CriticalPathsSection } from "./CriticalPathsSection";

describe("CriticalPathsSection", () => {
  it("AC-50…AC-53/NFR-4: lists files in rank order with a reason or the importer fallback, and opens each on GitHub at the indexed commit", () => {
    renderIntl(
      <CriticalPathsSection
        paths={[
          { path: "src/server.ts", importers: 7, reason: "Boots the HTTP server" },
          { path: "src/db/index.ts", importers: 12, reason: null },
        ]}
        repoFullName="acme/payments-api"
        commit="abc123"
      />,
    );

    const rows = screen.getAllByRole("listitem");
    expect(rows).toHaveLength(2);
    // Rank order from the API is kept (highest first).
    expect(rows[0]).toHaveTextContent("src/server.ts");
    expect(rows[0]).toHaveTextContent("Boots the HTTP server");
    // AC-52: no LLM reason → "Imported by N indexed files".
    expect(rows[1]).toHaveTextContent("src/db/index.ts");
    expect(rows[1]).toHaveTextContent("Imported by 12 indexed files");

    // AC-53: Open → github.com blob at the tour's indexed commit, new tab, no opener.
    const open = within(rows[1]!).getByRole("link", { name: "Open src/db/index.ts on GitHub" });
    expect(open).toHaveAttribute("href", "https://github.com/acme/payments-api/blob/abc123/src/db/index.ts");
    expect(open).toHaveAttribute("target", "_blank");
    expect(open.getAttribute("rel")).toMatch(/\bnoopener\b/);
  });
});
