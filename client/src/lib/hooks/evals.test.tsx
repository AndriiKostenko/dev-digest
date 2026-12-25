import { describe, it, expect, afterEach, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { EvalCaseInput, EvalRunDetail, EvalRunStatus, EvalRunSummary } from "@devdigest/shared";
import { mockFetch } from "@/test/fetch-mock";
import {
  EVAL_RUN_POLL_MS,
  evalKeys,
  useCreateEvalCase,
  useEvalCaseDraft,
  useEvalRun,
  useEvalRuns,
  useStartEvalRun,
  useUpdateEvalCase,
} from "./evals";

function setup() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  );
  return { qc, wrapper };
}

function run(status: EvalRunStatus, over: Partial<EvalRunSummary> = {}): EvalRunSummary {
  return {
    id: "run1",
    agent_id: "a1",
    agent_name: "Security Reviewer",
    status,
    started_at: "2026-12-20T10:00:00.000Z",
    finished_at: status === "running" ? null : "2026-12-20T10:01:00.000Z",
    agent_version: 7,
    model: "gpt-4.1",
    provider: "openai",
    prompt_sha256: "ab12cd34ef56",
    dataset_version: 3,
    dataset_hash: "ffeeddcc",
    progress: { done: status === "running" ? 1 : 2, total: 2 },
    metrics: null,
    cost_usd: null,
    cost_complete: true,
    duration_ms: null,
    error: null,
    ...over,
  };
}

/** Fetch stub settling in microtasks only, so fake timers fully control polling. */
function stubFetch(path: string, read: () => unknown) {
  const fn = vi.fn(async (input: RequestInfo | URL) => {
    expect(new URL(String(input)).pathname).toBe(path);
    return { ok: true, status: 200, json: async () => read() } as unknown as Response;
  });
  vi.stubGlobal("fetch", fn);
  return fn;
}

const INPUT: EvalCaseInput = {
  name: "hardcoded-key",
  input_diff: "--- a/src/x.ts\n+++ b/src/x.ts\n@@ -1,1 +1,2 @@\n a\n+b",
  expectations: [{ kind: "must_find", file: "src/x.ts", start_line: 2 }],
};

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("useEvalRuns / useEvalRun polling", () => {
  it("AC-42: re-fetches the history every 2 s while a run is running and stops at a terminal status", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"] });
    let status: EvalRunStatus = "running";
    const fetchFn = stubFetch("/agents/a1/eval-runs", () => [run(status), run("completed", { id: "run0" })]);
    const { wrapper } = setup();
    renderHook(() => useEvalRuns("a1"), { wrapper });

    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(fetchFn).toHaveBeenCalledTimes(1);
    await act(() => vi.advanceTimersByTimeAsync(EVAL_RUN_POLL_MS));
    expect(fetchFn).toHaveBeenCalledTimes(2);

    status = "partial";
    await act(() => vi.advanceTimersByTimeAsync(EVAL_RUN_POLL_MS));
    expect(fetchFn).toHaveBeenCalledTimes(3);
    await act(() => vi.advanceTimersByTimeAsync(20_000));
    expect(fetchFn).toHaveBeenCalledTimes(3);
  });

  it("AC-42: polls a running run's detail and stops once it is completed; a finished run is not polled", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"] });
    let status: EvalRunStatus = "running";
    const detail = (): EvalRunDetail =>
      ({ ...run(status), config: {} as EvalRunDetail["config"], results: [] }) as EvalRunDetail;
    const fetchFn = stubFetch("/eval-runs/run1", detail);
    const { wrapper } = setup();
    renderHook(() => useEvalRun("run1"), { wrapper });

    await act(() => vi.advanceTimersByTimeAsync(0));
    status = "completed";
    await act(() => vi.advanceTimersByTimeAsync(EVAL_RUN_POLL_MS));
    expect(fetchFn).toHaveBeenCalledTimes(2);
    await act(() => vi.advanceTimersByTimeAsync(20_000));
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });
});

describe("eval mutations", () => {
  it("AC-17: Run evals POSTs once and puts the running run on top of the cached history", async () => {
    const started = run("running", { id: "run2" });
    const { writes } = mockFetch({
      "POST /agents/a1/eval-runs": () => ({ status: 202, body: started }),
      "GET /agents/a1/eval-runs": () => ({ body: [started] }),
    });
    const { qc, wrapper } = setup();
    qc.setQueryData(evalKeys.runs("a1"), [run("completed")]);
    const { result } = renderHook(() => useStartEvalRun("a1"), { wrapper });

    act(() => result.current.mutate());
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(writes()).toEqual([{ method: "POST", path: "/agents/a1/eval-runs", body: undefined }]);
    expect(qc.getQueryData<EvalRunSummary[]>(evalKeys.runs("a1"))?.[0]?.id).toBe("run2");
  });

  it("AC-3/AC-13: draft, create and update hit their endpoints once each", async () => {
    const { writes } = mockFetch({
      "POST /findings/f1/eval-case-draft": () => ({ body: { agent_id: "a1" } }),
      "POST /agents/a1/eval-cases": (body) => ({ status: 201, body: { id: "c1", ...(body as object) } }),
      "PUT /eval-cases/c1": (body) => ({ body: { id: "c1", ...(body as object) } }),
    });
    const { wrapper } = setup();
    const draft = renderHook(() => useEvalCaseDraft(), { wrapper }).result;
    const create = renderHook(() => useCreateEvalCase("a1"), { wrapper }).result;
    const update = renderHook(() => useUpdateEvalCase("a1"), { wrapper }).result;

    await act(() => draft.current.mutateAsync("f1"));
    await act(() => create.current.mutateAsync(INPUT));
    await act(() => update.current.mutateAsync({ id: "c1", input: INPUT }));
    expect(writes()).toEqual([
      { method: "POST", path: "/findings/f1/eval-case-draft", body: undefined },
      { method: "POST", path: "/agents/a1/eval-cases", body: INPUT },
      { method: "PUT", path: "/eval-cases/c1", body: INPUT },
    ]);
  });
});
