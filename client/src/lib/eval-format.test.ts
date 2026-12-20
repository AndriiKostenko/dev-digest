import { describe, it, expect } from "vitest";
import { deltaDirection, formatCost, formatRatio, shortHash, signedDelta } from "./eval-format";

describe("eval-format", () => {
  it("AC-38: renders a null ratio as — and never as 0 % or 100 %", () => {
    expect(formatRatio(null)).toBe("—");
    expect(formatRatio(undefined)).toBe("—");
    expect(formatRatio(Number.NaN)).toBe("—");
    expect(formatRatio(0)).toBe("0%");
    expect(formatRatio(1)).toBe("100%");
    expect(formatRatio(0.825)).toBe("83%");
  });

  it("AC-43: a delta carries an arrow glyph and a sign, so it is not conveyed by colour alone", () => {
    expect(signedDelta(0.04)).toBe("▲ +4pt");
    expect(signedDelta(-0.02)).toBe("▼ -2pt");
    expect(signedDelta(0.001)).toBe("→ ±0pt");
    expect(signedDelta(null)).toBe("—");
    expect(signedDelta(1, "count")).toBe("▲ +1");
    expect(signedDelta(-2, "count")).toBe("▼ -2");
    expect(signedDelta(0, "count")).toBe("→ ±0");
    expect(signedDelta(0.02, "usd")).toBe("▲ +$0.020");
    expect(deltaDirection(-0.1)).toBe("down");
    expect(deltaDirection(null)).toBe("flat");
  });

  it("AC-47: shortens a hash to 8 characters", () => {
    expect(shortHash("ab12cd34ef56ab78")).toBe("ab12cd34");
    expect(shortHash("")).toBe("—");
  });

  it("AC-27: prefixes the cost with ≥ when a case cost is unknown", () => {
    expect(formatCost(0.23, true)).toBe("$0.230");
    expect(formatCost(0.23, false)).toBe("≥$0.230");
    expect(formatCost(null, false)).toBe("—");
  });
});
