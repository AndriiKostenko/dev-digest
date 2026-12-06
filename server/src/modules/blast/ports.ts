import type { BlastFacadeResult } from './domain.js';

/** Application ring: what the Blast Radius use case needs from storage. All queries are workspace-scoped. */
export interface BlastRepository {
  findPull(workspaceId: string, prId: string): Promise<{ id: string; repoId: string } | null>;
  /** Paths of the PR's changed files (`pr_files`). */
  listFilePaths(workspaceId: string, prId: string): Promise<string[]>;
}

/** The slice of the repo-intel facade the use case reads. Ready data only: no reparse, no model call. */
export interface BlastIndex {
  getBlastRadius(repoId: string, changedFiles: string[]): Promise<BlastFacadeResult>;
  getIndexState(repoId: string): Promise<{ status: string }>;
}
