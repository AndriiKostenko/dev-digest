import type { BlastRadius } from '@devdigest/shared';
import { NotFoundError } from '../../platform/errors.js';
import { buildBlastRadius } from './domain.js';
import type { BlastIndex, BlastRepository } from './ports.js';

/** Narrow dependencies: only what the use case calls. Built in module.ts. */
export interface BlastServiceDeps {
  repo: BlastRepository;
  index: BlastIndex;
}

/** Application ring: what else a PR's changes can affect, from the repo index. Reads only; no model call. */
export class BlastService {
  constructor(private readonly deps: BlastServiceDeps) {}

  async get(workspaceId: string, prId: string): Promise<BlastRadius> {
    const { repo, index } = this.deps;
    const pull = await repo.findPull(workspaceId, prId);
    if (!pull) throw new NotFoundError('Pull request not found');

    const paths = await repo.listFilePaths(workspaceId, prId);
    const result = await index.getBlastRadius(pull.repoId, paths);
    // The persistent path reports a partial index as non-degraded (D4): read the index status only then.
    const indexStatus = result.degraded ? null : (await index.getIndexState(pull.repoId)).status;
    return buildBlastRadius(result, indexStatus);
  }
}
