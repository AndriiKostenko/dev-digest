import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, act, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ContextAttachments, SaveContextAttachments } from "@devdigest/shared";

// The API boundary: a fake server that stores the last list each PUT commits. Each PUT resolves
// only when the test releases it, so the test controls the order the server sees.
const server = vi.hoisted(() => ({
  paths: [] as string[],
  pending: [] as Array<{ body: SaveContextAttachments; release: (fail?: boolean) => void }>,
}));
vi.mock("@/lib/api", () => ({
  api: {
    get: vi.fn(async () => ({ paths: server.paths })),
    put: vi.fn(
      (_url: string, body: SaveContextAttachments) =>
        new Promise<ContextAttachments>((resolve, reject) => {
          server.pending.push({
            body,
            release: (fail) => {
              if (fail) return reject(new Error("save failed"));
              server.paths = body.paths;
              resolve({ paths: body.paths });
            },
          });
        }),
    ),
  },
}));

import { projectContextKeys, useSetAgentContext } from "./project-context";

function setup() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  qc.setQueryData<ContextAttachments>(projectContextKeys.agent("a1"), { paths: [] });
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  );
  const { result } = renderHook(() => useSetAgentContext("a1"), { wrapper });
  const cached = () => qc.getQueryData<ContextAttachments>(projectContextKeys.agent("a1"))?.paths;
  return { result, cached };
}

beforeEach(() => {
  server.paths = [];
  server.pending = [];
});

describe("useSetAgentContext", () => {
  it("sends two quick saves one after another, so the last list ends on the server and in the cache", async () => {
    const { result, cached } = setup();

    act(() => result.current.mutate({ paths: ["docs/x.md"] }));
    act(() => result.current.mutate({ paths: ["docs/x.md", "docs/y.md"] }));

    // Optimistic: the cache shows the newest list before any PUT settles, but only the first PUT is sent.
    await waitFor(() => expect(cached()).toEqual(["docs/x.md", "docs/y.md"]));
    await waitFor(() => expect(server.pending).toHaveLength(1));

    // The second PUT starts only after the first one settles.
    await act(async () => server.pending[0]!.release());
    await waitFor(() => expect(server.pending).toHaveLength(2));
    expect(cached()).toEqual(["docs/x.md", "docs/y.md"]);

    await act(async () => server.pending[1]!.release());
    await waitFor(() => expect(result.current.isPending).toBe(false));
    expect(server.paths).toEqual(["docs/x.md", "docs/y.md"]);
    await waitFor(() => expect(cached()).toEqual(["docs/x.md", "docs/y.md"]));
  });

  it("rolls the cache back to the previous list when the save fails", async () => {
    const { result, cached } = setup();

    act(() => result.current.mutate({ paths: ["docs/x.md"] }));
    await waitFor(() => expect(cached()).toEqual(["docs/x.md"]));
    await waitFor(() => expect(server.pending).toHaveLength(1));

    await act(async () => server.pending[0]!.release(true));
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(cached()).toEqual([]);
  });
});
