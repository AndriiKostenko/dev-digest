import { describe, it, expect } from "vitest";
import { parseTab, skillHref } from "./helpers";

describe("parseTab", () => {
  it("keeps the known tabs and falls back to config for anything else", () => {
    expect(parseTab("config")).toBe("config");
    expect(parseTab("context")).toBe("context");
    expect(parseTab(null)).toBe("config");
    expect(parseTab("")).toBe("config");
    expect(parseTab("stats")).toBe("config");
    expect(parseTab("CONTEXT")).toBe("config");
  });
});

describe("skillHref", () => {
  it("builds the editor URL with the tab and encodes the id", () => {
    expect(skillHref("s1", "context")).toBe("/skills/s1?tab=context");
    expect(skillHref("a/b?c", "config")).toBe("/skills/a%2Fb%3Fc?tab=config");
  });
});
