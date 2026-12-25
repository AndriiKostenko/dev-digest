import { describe, it, expect } from "vitest";
import {
  EVAL_EXPECTATIONS_MAX,
  appendSkeleton,
  firstDiffFile,
  isFormValid,
  parseExpectations,
  toCaseInput,
} from "./helpers";

const DIFF = "diff --git a/src/db.ts b/src/db.ts\n--- a/src/db.ts\n+++ b/src/db.ts\n@@ -1,2 +1,3 @@\n a\n+b\n c";

describe("parseExpectations (AC-11)", () => {
  it("accepts a valid list, blank text as expect-clean, and drops unknown fields", () => {
    const ok = parseExpectations(
      '[{"kind":"must_find","file":"src/db.ts","start_line":2,"end_line":3,"severity":"CRITICAL","category":"security","extra":1}]',
    );
    expect(ok).toEqual({
      ok: true,
      value: [{ kind: "must_find", file: "src/db.ts", start_line: 2, end_line: 3, severity: "CRITICAL", category: "security" }],
    });
    expect(parseExpectations("  ")).toEqual({ ok: true, value: [] });
  });

  it("reports invalid JSON, or the first failing field path", () => {
    expect(parseExpectations("[{")).toEqual({ ok: false, error: "invalid_json" });
    expect(parseExpectations("{}")).toEqual({ ok: false, error: "invalid_field", path: "expectations" });
    const field = (json: string) => {
      const r = parseExpectations(json);
      return r.ok ? null : r.error === "invalid_field" ? r.path : r.error;
    };
    expect(field('[{"kind":"must_find","file":"a","start_line":1}, 3]')).toBe("expectations[1]");
    expect(field('[{"kind":"maybe","file":"a","start_line":1}]')).toBe("expectations[0].kind");
    expect(field('[{"kind":"must_find","file":"","start_line":1}]')).toBe("expectations[0].file");
    expect(field('[{"kind":"must_find","file":"a","start_line":0}]')).toBe("expectations[0].start_line");
    expect(field('[{"kind":"must_find","file":"a","start_line":1.5}]')).toBe("expectations[0].start_line");
    expect(field('[{"kind":"must_find","file":"a","start_line":5,"end_line":4}]')).toBe("expectations[0].end_line");
    expect(field('[{"kind":"must_find","file":"a","start_line":1,"severity":"INFO"}]')).toBe("expectations[0].severity");
    expect(field('[{"kind":"must_find","file":"a","start_line":1,"category":"docs"}]')).toBe("expectations[0].category");
    expect(field('[{"kind":"must_find","file":"a","start_line":1,"title":7}]')).toBe("expectations[0].title");
  });

  it("rejects inherited Object.prototype keys as kind or category", () => {
    for (const key of ["constructor", "toString", "__proto__"]) {
      expect(parseExpectations(`[{"kind":"${key}","file":"a.ts","start_line":1}]`)).toEqual({
        ok: false,
        error: "invalid_field",
        path: "expectations[0].kind",
      });
      expect(parseExpectations(`[{"kind":"must_find","file":"a.ts","start_line":1,"category":"${key}"}]`)).toEqual({
        ok: false,
        error: "invalid_field",
        path: "expectations[0].category",
      });
    }
  });

  it("rejects more expectations than the contract allows", () => {
    const many = JSON.stringify(
      Array.from({ length: EVAL_EXPECTATIONS_MAX + 1 }, () => ({ kind: "must_find", file: "a", start_line: 1 })),
    );
    expect(parseExpectations(many)).toEqual({ ok: false, error: "too_many", max: 50 });
  });
});

describe("finding skeleton (AC-12)", () => {
  it("appends a must_find on the diff's first file at start_line 1, and never overwrites invalid text", () => {
    expect(firstDiffFile(DIFF)).toBe("src/db.ts");
    expect(firstDiffFile("diff --git a/x.ts b/y.ts\n")).toBe("y.ts");
    expect(firstDiffFile("no diff")).toBeNull();

    const next = appendSkeleton('[{"kind":"must_not_flag","file":"src/db.ts","start_line":3}]', DIFF);
    expect(JSON.parse(next!)).toEqual([
      { kind: "must_not_flag", file: "src/db.ts", start_line: 3 },
      { kind: "must_find", file: "src/db.ts", start_line: 1 },
    ]);
    expect(JSON.parse(appendSkeleton("", DIFF)!)).toHaveLength(1);
    expect(appendSkeleton("[{", DIFF)).toBeNull();
  });
});

describe("form", () => {
  it("requires a name and a diff within the limits, and builds the body with meta or null", () => {
    const form = { name: " leak ", diff: DIFF, prTitle: "", prBody: "" };
    expect(isFormValid(form)).toBe(true);
    expect(isFormValid({ ...form, name: "  " })).toBe(false);
    expect(isFormValid({ ...form, name: "x".repeat(81) })).toBe(false);
    expect(isFormValid({ ...form, diff: "" })).toBe(false);
    expect(isFormValid({ ...form, prTitle: "t".repeat(301) })).toBe(false);

    expect(toCaseInput(form, [], { source_finding_id: "f1" })).toEqual({
      name: "leak",
      input_diff: DIFF,
      input_meta: null,
      expectations: [],
      notes: null,
      source_finding_id: "f1",
    });
    expect(toCaseInput({ ...form, prTitle: "Add db" }, [], undefined).input_meta).toEqual({ pr_title: "Add db" });
  });
});
