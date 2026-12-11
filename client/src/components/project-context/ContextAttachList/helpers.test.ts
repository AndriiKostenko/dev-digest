import { describe, it, expect } from "vitest";
import type { SpecFile } from "@devdigest/shared";
import { attachedTokens, buildRows, filterRows, moveBy, moveTo, sizeKb, splitPath, toggle } from "./helpers";

const doc = (path: string, tokens: number | null = 100, over: Partial<SpecFile> = {}): SpecFile => ({
  path,
  type: "docs",
  tokens,
  too_large: tokens == null,
  ...over,
});

const DOCS = [doc("docs/a.md", 10), doc("docs/b.md", 20), doc("specs/C.md", 30), doc("docs/big.md", null)];

describe("buildRows", () => {
  it("lists attached paths first in order, marks unknown ones missing, then the rest in list order", () => {
    const rows = buildRows(DOCS, ["specs/C.md", "gone.md", "docs/a.md"]);
    expect(rows.map((r) => [r.path, r.attached, r.position, r.doc ? "doc" : "missing"])).toEqual([
      ["specs/C.md", true, 1, "doc"],
      ["gone.md", true, 2, "missing"],
      ["docs/a.md", true, 3, "doc"],
      ["docs/b.md", false, null, "doc"],
      ["docs/big.md", false, null, "doc"],
    ]);
  });
});

describe("filterRows", () => {
  it("matches the path case-insensitively and keeps everything for a blank query", () => {
    const rows = buildRows(DOCS, []);
    expect(filterRows(rows, "c.MD").map((r) => r.path)).toEqual(["specs/C.md"]);
    expect(filterRows(rows, "  ")).toHaveLength(4);
  });
});

describe("toggle / moveTo / moveBy", () => {
  it("appends or removes a path", () => {
    expect(toggle(["a"], "b")).toEqual(["a", "b"]);
    expect(toggle(["a", "b"], "a")).toEqual(["b"]);
  });

  it("moves a path onto a target, and by one step clamped at the ends", () => {
    expect(moveTo(["a", "b", "c"], "c", "a")).toEqual(["c", "a", "b"]);
    expect(moveTo(["a", "b"], "x", "a")).toEqual(["a", "b"]);
    expect(moveBy(["a", "b", "c"], "a", 1)).toEqual(["b", "a", "c"]);
    expect(moveBy(["a", "b"], "a", -1)).toEqual(["a", "b"]);
    expect(moveBy(["a", "b"], "x", 1)).toEqual(["a", "b"]);
  });
});

describe("attachedTokens / sizeKb", () => {
  it("sums tokens of attached documents found in the repo only", () => {
    expect(attachedTokens(DOCS, ["docs/a.md", "specs/C.md", "gone.md", "docs/big.md"])).toBe(40);
    expect(attachedTokens(DOCS, [])).toBe(0);
  });

  it("rounds sizes up to KB", () => {
    expect(sizeKb(120_000)).toBe(118);
    expect(sizeKb(null)).toBeNull();
  });
});

describe("splitPath", () => {
  it("splits at the last slash and returns an empty folder for a root file", () => {
    expect(splitPath("docs/adr/0001-layers.md")).toEqual({ name: "0001-layers.md", folder: "docs/adr" });
    expect(splitPath("specs/api.md")).toEqual({ name: "api.md", folder: "specs" });
    expect(splitPath("README.md")).toEqual({ name: "README.md", folder: "" });
  });
});
