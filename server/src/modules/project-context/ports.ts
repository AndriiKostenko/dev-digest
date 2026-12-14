/**
 * Application ring: what the Project Context use cases need from storage and
 * from the tokenizer. Every query is workspace-scoped (through joins to
 * `agents`, `skills` and `repos`; the link tables carry no workspace id).
 */

/** Paths a run collects for one agent: its own, then each linked skill's in link order. */
export interface RunAttachedPaths {
  agentPaths: string[];
  skills: { enabled: boolean; paths: string[] }[];
}

export interface ProjectContextRepository {
  /** The repo's clone path (null while not cloned), or null when the repo is not in the workspace. */
  findRepoClone(workspaceId: string, repoId: string): Promise<{ clonePath: string | null } | null>;
  agentExists(workspaceId: string, agentId: string): Promise<boolean>;
  skillExists(workspaceId: string, skillId: string): Promise<boolean>;
  /** The agent's attached paths in saved order. */
  getAgentPaths(workspaceId: string, agentId: string): Promise<string[]>;
  getSkillPaths(workspaceId: string, skillId: string): Promise<string[]>;
  /**
   * Replace the agent's attachments with `paths` (position = index), in one
   * transaction. Returns false when the agent is not in the workspace. Never
   * touches `agents.version` or `agent_versions`.
   */
  setAgentPaths(workspaceId: string, agentId: string, paths: string[]): Promise<boolean>;
  /** As `setAgentPaths`, for a skill (no `skills.version` / `skill_versions` change). */
  setSkillPaths(workspaceId: string, skillId: string, paths: string[]): Promise<boolean>;
  /** Attached paths for a run of the agent (agent first, then linked skills in link order with `enabled`). */
  runPaths(workspaceId: string, agentId: string): Promise<RunAttachedPaths>;
  /**
   * SPEC-04: `runPaths` of every **enabled** agent of the workspace, in agent
   * `created_at` order (the PR brief's spec documents).
   */
  briefPaths(workspaceId: string): Promise<RunAttachedPaths[]>;
  /**
   * Distinct agents in the workspace that attach `path` directly or through a
   * linked, enabled skill. The agents' own `enabled` flag is ignored (D20).
   */
  countAgentsUsing(workspaceId: string, path: string): Promise<number>;
}

/** Token counter (the server tokenizer used for `skills_tokens`; AC-4). */
export interface TokenCounter {
  count(text: string): number;
}
