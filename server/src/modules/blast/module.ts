import type { Container } from '../../platform/container.js';
import { DrizzleBlastRepository } from './repository.js';
import { BlastService } from './service.js';

/**
 * Composition for the blast module: the only file that picks implementations
 * (the Drizzle repository and the repo-intel facade). Stateless.
 */
export function makeBlastModule(container: Container) {
  const service = new BlastService({
    repo: new DrizzleBlastRepository(container.db),
    index: container.repoIntel,
  });
  return { service };
}
