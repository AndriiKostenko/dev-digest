import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { Risk } from "@devdigest/shared";
import brief from "../../../../../../../../../../messages/en/brief.json";
import { RiskAreas } from "./RiskAreas";

const CHANGED = new Set(["src/middleware/ratelimit.ts", "src/config.ts"]);

const risk = (over: Partial<Risk>): Risk => ({
  kind: "correctness",
  title: "Limiter state is per process",
  explanation: "not shown",
  severity: "high",
  file_refs: ["src/middleware/ratelimit.ts"],
  ...over,
});

function renderRisks(risks: Risk[], repoFullName: string | null = "acme/api") {
  const onOpenFile = vi.fn();
  render(
    <NextIntlClientProvider locale="en" timeZone="UTC" messages={{ brief }}>
      <RiskAreas
        risks={risks}
        changedFiles={CHANGED}
        repoFullName={repoFullName}
        headSha="abc1234"
        onOpenFile={onOpenFile}
      />
    </NextIntlClientProvider>,
  );
  return onOpenFile;
}

afterEach(cleanup);

describe("RiskAreas", () => {
  it("AC-15/AC-21/AC-24: one row per risk with severity icon, title and first ref; refs navigate or link", () => {
    const onOpenFile = renderRisks([
      risk({ file_refs: ["src/middleware/ratelimit.ts", "src/config.ts"] }),
      risk({ title: "Config default changes", severity: "medium", file_refs: ["src/config.ts:4-6"] }),
      risk({ title: "Caller not updated", severity: "low", file_refs: ["src/api/public/webhooks.ts"] }),
      risk({ title: "No ref", severity: "low", file_refs: [] }),
    ]);

    const section = screen.getByRole("region", { name: "Risk areas" });
    const rows = within(section).getAllByRole("listitem");
    expect(rows).toHaveLength(4);

    // AC-15: severity icon named by severity, title, first ref only.
    expect(within(rows[0]!).getByRole("img", { name: "High severity" })).toBeInTheDocument();
    expect(within(rows[0]!).getByText("Limiter state is per process")).toBeInTheDocument();
    expect(within(rows[0]!).queryByText("src/config.ts")).not.toBeInTheDocument();
    expect(within(rows[1]!).getByRole("img", { name: "Medium severity" })).toBeInTheDocument();
    expect(within(rows[2]!).getByRole("img", { name: "Low severity" })).toBeInTheDocument();
    expect(screen.queryByText("not shown")).not.toBeInTheDocument();

    // AC-21: a changed-file ref opens Files changed; a `:n-m` suffix is not part of the path.
    fireEvent.click(within(rows[0]!).getByRole("button", { name: "src/middleware/ratelimit.ts" }));
    expect(onOpenFile).toHaveBeenLastCalledWith("src/middleware/ratelimit.ts");
    fireEvent.click(within(rows[1]!).getByRole("button", { name: "src/config.ts:4" }));
    expect(onOpenFile).toHaveBeenLastCalledWith("src/config.ts");

    // AC-24: a caller file outside the PR links to GitHub.
    expect(within(rows[2]!).getByRole("link", { name: "src/api/public/webhooks.ts" })).toHaveAttribute(
      "href",
      "https://github.com/acme/api/blob/abc1234/src/api/public/webhooks.ts",
    );
    expect(within(rows[3]!).queryByRole("button")).not.toBeInTheDocument();
  });

  it("AC-16: zero risks shows the empty text", () => {
    renderRisks([]);
    expect(screen.getByText("No notable risks flagged.")).toBeInTheDocument();
    expect(screen.queryByRole("listitem")).not.toBeInTheDocument();
  });
});
