import { describe, expect, it } from "vitest";
import { pickActiveSection } from "./useActiveSection";

const ids = ["a", "b", "c", "d"];

describe("pickActiveSection (AC-9 scroll-spy)", () => {
  it("highlights the section scrolled to the line, not the one above it whose bottom is still visible", () => {
    // After jumping to "b": its top sits on the line, "a" is above (its bottom may still show).
    expect(pickActiveSection(ids, [-400, 140, 700, 1200], 151, false)).toBe("b");
  });

  it("keeps the first section active before any section reaches the line", () => {
    expect(pickActiveSection(ids, [200, 700, 1200, 1700], 151, false)).toBe("a");
  });

  it("highlights the last section once the container is scrolled to the bottom", () => {
    expect(pickActiveSection(ids, [-900, -400, 60, 400], 151, true)).toBe("d");
  });

  it("ignores sections that are not rendered", () => {
    expect(pickActiveSection(ids, [-400, null, 100, 900], 151, false)).toBe("c");
  });

  it("returns null for no sections", () => {
    expect(pickActiveSection([], [], 151, false)).toBeNull();
  });
});
