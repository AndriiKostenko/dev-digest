import { describe, it, expect } from "vitest";
import type { SpecFile } from "@devdigest/shared";
import { globsLabel, pathSearch, pickSelected } from "./helpers";

const file = (path: string): SpecFile => ({ path, type: "docs", tokens: 10, too_large: false });

describe("ProjectContextView helpers", () => {
  it("pickSelected selects a listed requested path, marks an unlisted one missing, else the first file", () => {
    const files = [file("docs/a.md"), file("specs/b.md")];
    expect(pickSelected(files, "specs/b.md")).toEqual({ kind: "doc", file: files[1] });
    expect(pickSelected(files, "docs/old.md")).toEqual({ kind: "missing", path: "docs/old.md" });
    expect(pickSelected(files, "../etc/passwd.md")).toEqual({ kind: "missing", path: "../etc/passwd.md" });
    expect(pickSelected(files, null)).toEqual({ kind: "doc", file: files[0] });
    expect(pickSelected(files, "")).toEqual({ kind: "doc", file: files[0] });
    expect(pickSelected([], "docs/a.md")).toBeNull();
  });

  it("globsLabel joins the globs and pathSearch encodes the path", () => {
    expect(globsLabel(["**/docs/**/*.md", "**/specs/**/*.md"])).toBe("**/docs/**/*.md, **/specs/**/*.md");
    expect(pathSearch("docs/a b&c.md")).toBe("?path=docs%2Fa%20b%26c.md");
  });
});
