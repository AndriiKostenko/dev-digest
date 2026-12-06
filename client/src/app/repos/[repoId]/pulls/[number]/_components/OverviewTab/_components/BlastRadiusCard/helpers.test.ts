import { describe, expect, it } from "vitest";
import type { BlastResponse } from "@devdigest/shared";
import { blastStats, callerHref } from "./helpers";

describe("blastStats", () => {
  it("sums callers and counts unique endpoints and crons across groups", () => {
    const blast: BlastResponse = {
      changed_symbols: [
        { name: "a", file: "a.ts", kind: "function" },
        { name: "b", file: "b.ts", kind: "function" },
      ],
      downstream: [
        {
          symbol: "a",
          callers: [
            { name: "x", file: "x.ts", line: 1 },
            { name: "y", file: "y.ts", line: 2 },
          ],
          endpoints_affected: ["GET /a", "POST /b"],
          crons_affected: ["nightly"],
        },
        {
          symbol: "b",
          callers: [{ name: "z", file: "z.ts", line: 3 }],
          endpoints_affected: ["GET /a"],
          crons_affected: [],
        },
      ],
      summary: "",
      degraded: false,
      degraded_reason: null,
    };
    expect(blastStats(blast)).toEqual({ symbols: 2, callers: 3, endpoints: 2, crons: 1 });
  });
});

describe("callerHref", () => {
  it("links to the caller line at the PR head", () => {
    expect(callerHref("acme/web", "abc", "src/api/public/index.ts", 23)).toBe(
      "https://github.com/acme/web/blob/abc/src/api/public/index.ts#L23",
    );
  });

  it("returns null without a repo name", () => {
    expect(callerHref(null, "abc", "src/a.ts", 1)).toBeNull();
  });
});
