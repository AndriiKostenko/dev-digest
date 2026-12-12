/* useResync — Resync for the Project Context page (AC-19). `POST /repos/:id/refresh` only enqueues
   the clone job, so the document list is reloaded once the clone has finished: the repos list is
   polled until the repo's `last_polled_at` (bumped by the clone job) moves past the value seen at
   the click. If it never moves (the clone job failed), the list is reloaded after a time limit. */
"use client";

import { useEffect, useState } from "react";
import { useRefreshRepo, useRepos } from "@/lib/hooks/core";

const POLL_MS = 1500;
/** The job runner's own timeout is 120 s per attempt; stop waiting after that and reload anyway. */
const MAX_WAIT_MS = 120_000;

export function useResync(repoId: string, reloadList: () => unknown) {
  const refresh = useRefreshRepo();
  // `last_polled_at` seen when the user pressed Resync; null while no resync is waiting.
  const [since, setSince] = useState<{ syncedAt: string | null } | null>(null);
  const waiting = since !== null;
  const repos = useRepos(waiting ? POLL_MS : false);
  const syncedAt = repos.data?.find((r) => r.id === repoId)?.last_polled_at ?? null;
  const synced = waiting && syncedAt !== since.syncedAt;

  useEffect(() => {
    if (!synced) return;
    setSince(null);
    void reloadList();
  }, [synced, reloadList]);

  useEffect(() => {
    if (!waiting) return;
    const timer = setTimeout(() => {
      setSince(null);
      void reloadList();
    }, MAX_WAIT_MS);
    return () => clearTimeout(timer);
  }, [waiting, reloadList]);

  const start = () => {
    const before = syncedAt;
    refresh.mutate(repoId, { onSuccess: () => setSince({ syncedAt: before }) });
  };

  return { start, pending: refresh.isPending || waiting, error: refresh.error };
}
