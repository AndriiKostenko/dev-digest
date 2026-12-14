import { describe, it, expect, afterEach, vi } from "vitest";
import { act, render, renderHook, screen, waitFor } from "@testing-library/react";
import { MutationCache, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { PrBrief, PrBriefResponse } from "@devdigest/shared";
import { mockFetch } from "@/test/fetch-mock";
import { ToastProvider, notify } from "@/lib/toast";
import { briefKeys, useGenerateBrief, usePrBrief } from "./brief";

const BRIEF: PrBrief = {
  head_sha: "abc1234ffff",
  generated_at: "2026-12-12T10:00:00.000Z",
  provider: "openrouter",
  model: "google/gemini-2.5-flash",
  summary: "Adds rate limiting to public endpoints.",
  risks: [],
  review_focus: [],
  inputs: [],
  dropped: { risks: 0, review_focus: 0 },
};

const response = (brief: PrBrief | null): PrBriefResponse => ({
  brief,
  stale: false,
  current_head_sha: "abc1234ffff",
});

/** Mirrors lib/providers.tsx: every failed mutation raises an error toast (client INSIGHTS). */
function setup() {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    mutationCache: new MutationCache({ onError: (err) => notify.error(err.message) }),
  });
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={qc}>
      <ToastProvider>{children}</ToastProvider>
    </QueryClientProvider>
  );
  return { qc, wrapper };
}

afterEach(() => vi.unstubAllGlobals());

describe("usePrBrief", () => {
  it("reads GET /pulls/:id/brief", async () => {
    mockFetch({ "GET /pulls/pr1/brief": () => ({ body: response(null) }) });
    const { wrapper } = setup();
    const { result } = renderHook(() => usePrBrief("pr1"), { wrapper });
    await waitFor(() => expect(result.current.data).toEqual(response(null)));
  });
});

describe("useGenerateBrief", () => {
  it("AC-7/AC-9: one POST per mutate, and the returned brief replaces the cache", async () => {
    const generated = response(BRIEF);
    const { writes } = mockFetch({ "POST /pulls/pr1/brief": () => ({ body: generated }) });
    const { qc, wrapper } = setup();
    qc.setQueryData(briefKeys.pr("pr1"), response(null));
    const { result } = renderHook(() => useGenerateBrief("pr1"), { wrapper });

    act(() => result.current.mutate());
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(writes()).toEqual([{ method: "POST", path: "/pulls/pr1/brief", body: undefined }]);
    expect(qc.getQueryData(briefKeys.pr("pr1"))).toEqual(generated);
  });

  it("AC-11: a failure keeps the previous brief and shows the API message in a toast", async () => {
    mockFetch({
      "POST /pulls/pr1/brief": () => ({
        status: 502,
        body: { error: { code: "external_service", message: "Brief generation failed: openrouter timed out" } },
      }),
    });
    const { qc, wrapper } = setup();
    const previous = response(BRIEF);
    qc.setQueryData(briefKeys.pr("pr1"), previous);

    function Probe() {
      const generate = useGenerateBrief("pr1");
      return (
        <button type="button" onClick={() => generate.mutate()}>
          go
        </button>
      );
    }
    render(<Probe />, { wrapper });
    act(() => screen.getByRole("button", { name: "go" }).click());

    expect(await screen.findByText("Brief generation failed: openrouter timed out")).toBeInTheDocument();
    expect(qc.getQueryData(briefKeys.pr("pr1"))).toEqual(previous);
  });
});
