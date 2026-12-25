import { describe, it, expect } from "vitest";
import { linePromptDiff, showScoredCounts } from "./helpers";

describe("linePromptDiff", () => {
  it("keeps common lines and marks removed and added lines in order", () => {
    const base = "You are a reviewer.\nReturn at most 5 findings.\nCite file and lines.";
    const head = "You are a reviewer.\nReturn at most 5 findings.\nFlag unused imports.\nCite file and lines.";
    expect(linePromptDiff(base, head)).toEqual([
      { op: "same", text: "You are a reviewer." },
      { op: "same", text: "Return at most 5 findings." },
      { op: "add", text: "Flag unused imports." },
      { op: "same", text: "Cite file and lines." },
    ]);
  });

  it("shows a changed line as a removal followed by an addition", () => {
    expect(linePromptDiff("a\nold\nc", "a\nnew\nc")).toEqual([
      { op: "same", text: "a" },
      { op: "del", text: "old" },
      { op: "add", text: "new" },
      { op: "same", text: "c" },
    ]);
  });

  it("handles empty sides, CRLF and identical prompts", () => {
    expect(linePromptDiff("", "x\ny")).toEqual([
      { op: "add", text: "x" },
      { op: "add", text: "y" },
    ]);
    expect(linePromptDiff("x", "")).toEqual([{ op: "del", text: "x" }]);
    expect(linePromptDiff("x\r\ny", "x\ny")).toEqual([
      { op: "same", text: "x" },
      { op: "same", text: "y" },
    ]);
  });

  it("falls back to a full replace for very large prompts", () => {
    const big = Array.from({ length: 2500 }, (_, i) => `line ${i}`).join("\n");
    const out = linePromptDiff(big, `${big}\nextra`);
    expect(out.filter((l) => l.op === "del")).toHaveLength(2500);
    expect(out.filter((l) => l.op === "add")).toHaveLength(2501);
  });
});

describe("showScoredCounts", () => {
  it("is true when either run is partial", () => {
    expect(showScoredCounts({ status: "completed" }, { status: "completed" })).toBe(false);
    expect(showScoredCounts({ status: "partial" }, { status: "completed" })).toBe(true);
    expect(showScoredCounts({ status: "completed" }, { status: "partial" })).toBe(true);
  });
});
