import { describe, it, expect, afterEach, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { OnboardingState } from "@devdigest/shared";
import { mockFetch } from "@/test/fetch-mock";
import { makeState, makeTour } from "@/test/onboarding";
import { ApiError } from "@/lib/api";
import { onboardingKeys, useGenerateOnboarding, useOnboarding, useResyncOnboarding } from "./onboarding";

function setup() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  );
  return { qc, wrapper };
}

/** Fetch stub whose response settles in microtasks only, so fake timers fully control polling
    (a real `Response` body is read on a macrotask the fake clock does not drive). */
function stubStateFetch(read: () => OnboardingState) {
  const fn = vi.fn(async (input: RequestInfo | URL) => {
    expect(new URL(String(input)).pathname).toBe("/repos/r1/onboarding");
    return { ok: true, status: 200, json: async () => read() } as unknown as Response;
  });
  vi.stubGlobal("fetch", fn);
  return fn;
}

const gets = (calls: { method: string; path: string }[]) =>
  calls.filter((c) => c.method === "GET" && c.path === "/repos/r1/onboarding").length;

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("useOnboarding", () => {
  it("AC-44: re-fetches the tour state every 5 s while the clone is in progress, and stops once it exists", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"] });
    let clone: OnboardingState["clone"] = "cloning";
    const fetchFn = stubStateFetch(() => makeState({ clone, stored: false }));
    const { qc, wrapper } = setup();
    const { result } = renderHook(() => useOnboarding("r1"), { wrapper });

    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(result.current.data?.clone).toBe("cloning");
    expect(fetchFn).toHaveBeenCalledTimes(1);

    await act(() => vi.advanceTimersByTimeAsync(4_900));
    expect(fetchFn).toHaveBeenCalledTimes(1);
    await act(() => vi.advanceTimersByTimeAsync(100));
    expect(fetchFn).toHaveBeenCalledTimes(2);

    // The clone finishes: the next poll reads `ready`, after which polling stops.
    clone = "ready";
    await act(() => vi.advanceTimersByTimeAsync(5_000));
    expect(fetchFn).toHaveBeenCalledTimes(3);
    // Read the cache: the React re-render runs on a scheduler task the fake clock does not drive.
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(qc.getQueryData<OnboardingState>(onboardingKeys.state("r1"))?.clone).toBe("ready");
    await act(() => vi.advanceTimersByTimeAsync(20_000));
    expect(fetchFn).toHaveBeenCalledTimes(3);
  });

  it("AC-44: does not poll a repository whose clone is ready or missing", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"] });
    const fetchFn = stubStateFetch(() => makeState({ clone: "missing" }));
    const { wrapper } = setup();
    renderHook(() => useOnboarding("r1"), { wrapper });
    await act(() => vi.advanceTimersByTimeAsync(20_000));
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });
});

describe("useGenerateOnboarding", () => {
  it("AC-16: POSTs /repos/:id/onboarding/generate and shows the returned tour", async () => {
    const generated = makeState({ tour: makeTour({ generated_at: "2026-12-12T09:59:00.000Z" }) });
    const { writes } = mockFetch({ "POST /repos/r1/onboarding/generate": () => ({ body: generated }) });
    const { qc, wrapper } = setup();
    qc.setQueryData(onboardingKeys.state("r1"), makeState({ stored: false }));
    const { result } = renderHook(() => useGenerateOnboarding("r1"), { wrapper });

    act(() => result.current.mutate());
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(writes()).toEqual([{ method: "POST", path: "/repos/r1/onboarding/generate", body: undefined }]);
    expect(qc.getQueryData(onboardingKeys.state("r1"))).toEqual(generated);
  });

  it("AC-23/AC-24: a model failure surfaces the API message and the skeleton in error.details.tour; the cache is untouched", async () => {
    const previous = makeState();
    const skeleton = makeTour({ status: "unavailable", generated_at: null });
    mockFetch({
      "POST /repos/r1/onboarding/generate": () => ({
        status: 502,
        body: {
          error: {
            code: "external_service",
            message: "openai gpt-4o failed. Check Settings → Feature Models.",
            details: { provider: "openai", model: "gpt-4o", tour: skeleton },
          },
        },
      }),
    });
    const { qc, wrapper } = setup();
    qc.setQueryData(onboardingKeys.state("r1"), previous);
    const { result } = renderHook(() => useGenerateOnboarding("r1"), { wrapper });

    act(() => result.current.mutate());
    await waitFor(() => expect(result.current.isError).toBe(true));
    const err = result.current.error as ApiError;
    expect(err).toBeInstanceOf(ApiError);
    expect(err.message).toBe("openai gpt-4o failed. Check Settings → Feature Models.");
    expect((err.details as { tour: unknown }).tour).toEqual(skeleton);
    expect(qc.getQueryData(onboardingKeys.state("r1"))).toEqual(previous);
  });
});

describe("useResyncOnboarding", () => {
  it("AC-41: Resync calls POST /repos/:id/refresh, then re-reads the tour state", async () => {
    let clone: OnboardingState["clone"] = "missing";
    const { calls, writes } = mockFetch({
      "GET /repos/r1/onboarding": () => ({ body: makeState({ clone }) }),
      "POST /repos/r1/refresh": () => {
        clone = "cloning";
        return { body: { id: "r1" } };
      },
    });
    const { wrapper } = setup();
    const { result } = renderHook(() => ({ state: useOnboarding("r1"), resync: useResyncOnboarding("r1") }), {
      wrapper,
    });
    await waitFor(() => expect(result.current.state.data?.clone).toBe("missing"));

    act(() => result.current.resync.resync());
    await waitFor(() => expect(result.current.state.data?.clone).toBe("cloning"));
    expect(writes().map((w) => `${w.method} ${w.path}`)).toEqual(["POST /repos/r1/refresh"]);
    expect(gets(calls)).toBe(2);
  });
});
