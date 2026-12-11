/* hooks/project-context.ts — React Query hooks for Project Context (SPEC-01): the Markdown
   documents found in a repo's default-branch clone, one document's content, how many agents use
   a document, and the ordered document paths attached to an agent or a skill. */
"use client";

import { useMutation, useQuery, useQueryClient, type QueryKey } from "@tanstack/react-query";
import type {
  ContextAttachments,
  ContextDocument,
  ContextDocumentList,
  ContextUsage,
  SaveContextAttachments,
} from "@devdigest/shared";
import { api } from "../api";

/** One factory for the project-context domain: generic → specific, so a prefix invalidates a branch. */
export const projectContextKeys = {
  all: ["project-context"] as const,
  repo: (repoId: string) => [...projectContextKeys.all, "repo", repoId] as const,
  list: (repoId: string) => [...projectContextKeys.repo(repoId), "list"] as const,
  doc: (repoId: string, path: string) => [...projectContextKeys.repo(repoId), "doc", path] as const,
  usages: () => [...projectContextKeys.all, "usage"] as const,
  usage: (path: string) => [...projectContextKeys.usages(), path] as const,
  agent: (id: string) => [...projectContextKeys.all, "agent", id] as const,
  skill: (id: string) => [...projectContextKeys.all, "skill", id] as const,
};

const pathQuery = (path: string) => `?path=${encodeURIComponent(path)}`;

/** Documents matched in the repo's clone. Fails with `clone_not_ready` (409) while there is no clone. */
export function useContextDocuments(repoId: string | null | undefined) {
  return useQuery({
    queryKey: projectContextKeys.list(repoId ?? ""),
    queryFn: () => api.get<ContextDocumentList>(`/repos/${repoId}/context`),
    enabled: !!repoId,
  });
}

/** One listed document with its content. Off while no path is given. */
export function useContextDocument(repoId: string | null | undefined, path: string | null | undefined) {
  return useQuery({
    queryKey: projectContextKeys.doc(repoId ?? "", path ?? ""),
    queryFn: () => api.get<ContextDocument>(`/repos/${repoId}/context/file${pathQuery(path ?? "")}`),
    enabled: !!repoId && !!path,
  });
}

/** Number of distinct agents that attach `path`, directly or through an enabled skill. */
export function useContextUsage(path: string | null | undefined) {
  return useQuery({
    queryKey: projectContextKeys.usage(path ?? ""),
    queryFn: () => api.get<ContextUsage>(`/context/usage${pathQuery(path ?? "")}`),
    enabled: !!path,
    retry: false,
  });
}

export function useAgentContext(agentId: string | null | undefined) {
  return useQuery({
    queryKey: projectContextKeys.agent(agentId ?? ""),
    queryFn: () => api.get<ContextAttachments>(`/agents/${agentId}/context`),
    enabled: !!agentId,
  });
}

export function useSkillContext(skillId: string | null | undefined) {
  return useQuery({
    queryKey: projectContextKeys.skill(skillId ?? ""),
    queryFn: () => api.get<ContextAttachments>(`/skills/${skillId}/context`),
    enabled: !!skillId,
  });
}

interface SaveContextCtx {
  previous: ContextAttachments | undefined;
}

/**
 * Saves the full ordered path list. Optimistic: the cache shows the new list at once.
 * Last change wins: saves for one owner share a mutation `scope`, so their PUTs reach the server
 * one after another in click order (the last list is written last). While a newer save for the
 * same owner is pending, an older save neither rolls back nor writes its response, and only the
 * last settled save refetches.
 */
function useSaveContext(key: QueryKey, url: string) {
  const qc = useQueryClient();
  const mutationKey = [...key, "save"];
  const isLast = () => qc.isMutating({ mutationKey }) <= 1;
  return useMutation<ContextAttachments, Error, SaveContextAttachments, SaveContextCtx>({
    mutationKey,
    scope: { id: mutationKey.join("/") },
    mutationFn: (body) => api.put<ContextAttachments>(url, body),
    onMutate: async ({ paths }) => {
      await qc.cancelQueries({ queryKey: key });
      const previous = qc.getQueryData<ContextAttachments>(key);
      qc.setQueryData<ContextAttachments>(key, { paths });
      return { previous };
    },
    onError: (_err, _body, ctx) => {
      if (isLast()) qc.setQueryData(key, ctx?.previous);
    },
    onSuccess: (saved) => {
      if (isLast()) qc.setQueryData(key, saved);
    },
    onSettled: () => {
      if (!isLast()) return;
      void qc.invalidateQueries({ queryKey: key });
      void qc.invalidateQueries({ queryKey: projectContextKeys.usages() });
    },
  });
}

export function useSetAgentContext(agentId: string) {
  return useSaveContext(projectContextKeys.agent(agentId), `/agents/${agentId}/context`);
}

export function useSetSkillContext(skillId: string) {
  return useSaveContext(projectContextKeys.skill(skillId), `/skills/${skillId}/context`);
}
