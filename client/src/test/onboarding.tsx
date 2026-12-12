/* Test-only fixtures for the Onboarding Tour (SPEC-03): a tour/state factory and an intl + toast
   wrapper. Values are spec examples (5,000 of 12,450 files, five sections), not code output. */
import type { ReactNode } from "react";
import { vi } from "vitest";
import { render, type RenderResult } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { OnboardingState, OnboardingTour } from "@devdigest/shared";
import { ToastProvider } from "@/lib/toast";
import onboarding from "../../messages/en/onboarding.json";

/** Fixed "now" for relative times: 2026-12-12 10:00 UTC. */
export const NOW = new Date("2026-12-12T10:00:00.000Z");

export function makeTour(overrides: Partial<OnboardingTour> = {}): OnboardingTour {
  return {
    status: "complete",
    reasons: [],
    coverage: { indexed_files: 5000, js_ts_files: 12450, bounded: 0, index_status: "full" },
    indexed_commit: "abc123",
    generated_at: "2026-12-12T08:00:00.000Z",
    dropped_items: 0,
    sections: {
      architecture: {
        stack: { languages: ["TypeScript"], frameworks: ["Fastify"], package_manager: "pnpm", services: ["postgres"] },
        folders: [{ path: "src", files: 120 }],
        prose: "Requests enter at src/server.ts.",
        diagram: null,
      },
      critical_paths: [{ path: "src/server.ts", importers: 7, reason: "Boots the HTTP server" }],
      run_steps: [{ id: "install", command: "pnpm install", note: "Installs dependencies" }],
      reading_path: [{ path: "src/db.ts", importers: 4, reason: null }],
      first_tasks: [{ title: "Add a health route", description: "Return 200 from /health", paths: ["src/server.ts"] }],
    },
    ...overrides,
  };
}

export function makeState(overrides: Partial<OnboardingState> = {}): OnboardingState {
  return { clone: "ready", stored: true, tour: makeTour(), current_indexed_commit: "abc123", ...overrides };
}

export function IntlToast({ children }: { children: ReactNode }) {
  return (
    <NextIntlClientProvider locale="en" timeZone="UTC" now={NOW} messages={{ onboarding }}>
      <ToastProvider>{children}</ToastProvider>
    </NextIntlClientProvider>
  );
}

export function renderIntl(ui: ReactNode): RenderResult {
  return render(<IntlToast>{ui}</IntlToast>);
}

/** Installs a `navigator.clipboard.writeText` spy; call the returned function to remove it. */
export function stubClipboard(writeText: (text: string) => Promise<void> = async () => {}) {
  const spy = vi.fn(writeText);
  Object.defineProperty(navigator, "clipboard", { value: { writeText: spy }, configurable: true });
  return {
    writeText: spy,
    restore: () => {
      // jsdom has no clipboard: drop the own property again.
      delete (navigator as unknown as Record<string, unknown>).clipboard;
    },
  };
}
