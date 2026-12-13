import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { ReviewFocusItem } from "@devdigest/shared";
import brief from "../../../../../../../../../../messages/en/brief.json";
import { ReviewFocusCard } from "./ReviewFocusCard";

const CHANGED = new Set(["src/middleware/ratelimit.ts", "src/api/a b.ts"]);

function renderCard(items: ReviewFocusItem[]) {
  const onOpenFile = vi.fn();
  render(
    <NextIntlClientProvider locale="en" timeZone="UTC" messages={{ brief }}>
      <ReviewFocusCard
        items={items}
        changedFiles={CHANGED}
        repoFullName="acme/api"
        headSha="abc1234"
        onOpenFile={onOpenFile}
      />
    </NextIntlClientProvider>,
  );
  return onOpenFile;
}

afterEach(cleanup);

describe("ReviewFocusCard", () => {
  it("AC-17/AC-20/AC-24: heading with count, rows `file:line — reason` in API order; files navigate or link", () => {
    const onOpenFile = renderCard([
      { file: "src/middleware/ratelimit.ts", line: 12, reason: "token bucket refill" },
      { file: "src/api/public/webhooks.ts", line: 5, reason: "caller of the limiter" },
      { file: "src/api/a b.ts", line: 1, reason: "new export" },
    ]);

    const section = screen.getByRole("region", { name: "Review focus — read these first" });
    expect(within(section).getByText("3 items")).toBeInTheDocument();
    const rows = within(section).getAllByRole("listitem");
    expect(rows.map((r) => r.textContent)).toEqual([
      "src/middleware/ratelimit.ts:12 — token bucket refill",
      "src/api/public/webhooks.ts:5 — caller of the limiter",
      "src/api/a b.ts:1 — new export",
    ]);

    // AC-20: a changed file opens on Files changed.
    fireEvent.click(within(rows[0]!).getByRole("button", { name: "src/middleware/ratelimit.ts:12" }));
    expect(onOpenFile).toHaveBeenCalledWith("src/middleware/ratelimit.ts");
    fireEvent.click(within(rows[2]!).getByRole("button", { name: "src/api/a b.ts:1" }));
    expect(onOpenFile).toHaveBeenLastCalledWith("src/api/a b.ts");

    // AC-24: a caller file outside the PR links to GitHub with the line.
    expect(within(rows[1]!).getByRole("link")).toHaveAttribute(
      "href",
      "https://github.com/acme/api/blob/abc1234/src/api/public/webhooks.ts#L5",
    );
  });

  it("AC-18: zero items shows the empty text", () => {
    renderCard([]);
    expect(screen.getByText("No review focus items for this PR.")).toBeInTheDocument();
    expect(screen.getByText("0 items")).toBeInTheDocument();
    expect(screen.queryByRole("listitem")).not.toBeInTheDocument();
  });
});
