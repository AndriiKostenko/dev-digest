import { describe, it, expect } from "vitest";
import { ApiError } from "@/lib/api";
import { confidenceTone, deriveErrorMessage, sourceStatusTone } from "./helpers";

describe("IntentCard helpers", () => {
  it("maps confidence to a tone: high ok, medium warn, low crit", () => {
    expect(confidenceTone("high").color).toBe("var(--ok)");
    expect(confidenceTone("medium").color).toBe("var(--warn)");
    expect(confidenceTone("low").color).toBe("var(--crit)");
  });

  it("maps every source status to a tone", () => {
    expect(sourceStatusTone("fetched").color).toBe("var(--ok)");
    expect(sourceStatusTone("truncated").color).toBe("var(--warn)");
    expect(sourceStatusTone("empty").color).toBe("var(--info)");
    expect(sourceStatusTone("unavailable").color).toBe("var(--crit)");
  });

  it("uses the API error envelope message only", () => {
    expect(deriveErrorMessage(new ApiError("OPENROUTER_API_KEY is not configured", 500, "config_error"))).toBe(
      "OPENROUTER_API_KEY is not configured",
    );
    expect(deriveErrorMessage(new Error("TypeError: boom at x.js:1"))).toBeNull();
    expect(deriveErrorMessage(undefined)).toBeNull();
  });
});
