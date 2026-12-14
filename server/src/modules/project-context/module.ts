import type { Container } from '../../platform/container.js';
import { FsDocumentSource } from '../../adapters/documents/index.js';
import { DEFAULT_CONTEXT_GLOBS } from './domain.js';
import { DrizzleProjectContextRepository } from './repository.js';
import {
  ProjectContextService,
  type ProjectContextBriefPort,
  type ProjectContextRunPort,
} from './service.js';

/**
 * One ProjectContextService per app: its token-count cache (NFR-1) must be
 * shared by every request and, later, by review runs. Keyed on the Container
 * like `intent/module.ts`; a WeakMap lets a closed test app's service be collected.
 */
const services = new WeakMap<Container, ProjectContextService>();

/** Composition for the project-context module: the only file that picks implementations. */
export function makeProjectContextModule(container: Container) {
  let service = services.get(container);
  if (!service) {
    service = new ProjectContextService({
      repo: new DrizzleProjectContextRepository(container.db),
      documents: new FsDocumentSource(),
      tokens: container.tokenizer,
      globs: container.config.projectContextGlobs ?? DEFAULT_CONTEXT_GLOBS,
    });
    services.set(container, service);
  }
  return { service };
}

/** The review executor's narrow view of the app's single ProjectContextService. */
export function projectContextForReview(container: Container): ProjectContextRunPort {
  return makeProjectContextModule(container).service;
}

/** The brief module's narrow view of the app's single ProjectContextService (SPEC-04). */
export function projectContextForBrief(container: Container): ProjectContextBriefPort {
  return makeProjectContextModule(container).service;
}
