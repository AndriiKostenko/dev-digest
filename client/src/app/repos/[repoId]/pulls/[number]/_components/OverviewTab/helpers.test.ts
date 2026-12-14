import { describe, it, expect } from "vitest";
import { diffFileHref, shortSha } from "./helpers";

describe("OverviewTab helpers", () => {
  it("shortens a SHA to 7 chars and keeps unknown SHAs empty", () => {
    expect(shortSha("abc1234def5678")).toBe("abc1234");
    expect(shortSha("abc")).toBe("abc");
    expect(shortSha("")).toBe("");
    expect(shortSha(null)).toBe("");
  });

  it("builds the Files changed link with the URL-encoded path and keeps other params", () => {
    expect(diffFileHref("", "src/a b.ts")).toBe("?tab=diff&file=src%2Fa%20b.ts");
    expect(diffFileHref("?tab=overview", "src/a.ts")).toBe("?tab=diff&file=src%2Fa.ts");
    expect(diffFileHref("trace=r1&tab=overview&file=old.ts", "a&b?.ts")).toBe("?trace=r1&tab=diff&file=a%26b%3F.ts");
  });
});
