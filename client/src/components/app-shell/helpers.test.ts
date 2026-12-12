import { describe, it, expect } from "vitest";
import { NAV, resolveHref } from "@devdigest/ui";
import { activeKeyFor } from "./helpers";

describe("sidebar: Onboarding Tour entry (SPEC-03)", () => {
  it("AC-1: WORKSPACE lists Onboarding Tour between Pull Requests and Project Context, linking to the active repo's tour", () => {
    const workspace = NAV.find((g) => g.section === "WORKSPACE");
    expect(workspace?.items.map((i) => i.label)).toEqual(["Pull Requests", "Onboarding Tour", "Project Context"]);

    const tour = workspace!.items[1]!;
    expect(tour.key).toBe("onboarding-tour");
    expect(resolveHref(tour.href, "r1")).toBe("/repos/r1/onboarding");
  });

  it("AC-3: marks Onboarding Tour active on /repos/<id>/onboarding", () => {
    expect(activeKeyFor("/repos/r1/onboarding")).toBe("onboarding-tour");
    expect(activeKeyFor("/repos/r1/onboarding/")).toBe("onboarding-tour");
  });

  it("AC-4: does not mark Onboarding Tour active on the add-repository page /onboarding", () => {
    expect(activeKeyFor("/onboarding")).not.toBe("onboarding-tour");
    expect(activeKeyFor("/onboarding/")).not.toBe("onboarding-tour");
    // Neighbouring repo routes keep their own keys.
    expect(activeKeyFor("/repos/r1/pulls")).toBe("pulls");
    expect(activeKeyFor("/repos/r1/context")).toBe("context");
  });
});
