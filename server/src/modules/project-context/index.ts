/** Public API of the project-context module for other modules. Import from here, never from the module's internals. */
export { projectContextForReview, projectContextForBrief } from './module.js';
export type {
  ProjectContextService,
  ProjectContextRunPort,
  ProjectContextRun,
  ProjectContextBriefPort,
  ProjectContextBrief,
} from './service.js';
export { projectContextLogLine } from './domain.js';
