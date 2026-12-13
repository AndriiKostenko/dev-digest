import type { Container } from '../../platform/container.js';
import { makeBlastModule } from '../blast/index.js';
import { intentForBrief } from '../intent/index.js';
import { projectContextForBrief } from '../project-context/index.js';
import { resolveFeatureModel } from '../settings/index.js';
import { makeSmartDiffModule } from '../smart-diff/index.js';
import type { Logger } from './ports.js';
import { DrizzleBriefRepository } from './repository.js';
import { BriefService } from './service.js';

/**
 * One BriefService per app: its single-flight map must be shared by every
 * request of that app (AC-44, server/INSIGHTS.md). Keyed on the Container, the
 * per-app root; a WeakMap lets a closed test app's service be collected.
 */
const services = new WeakMap<Container, BriefService>();

/**
 * Composition for the brief module: the only file that picks implementations
 * (the Drizzle repository and the other modules' read ports). routes.ts calls it
 * once per app; tests build BriefService with fakes.
 */
export function makeBriefModule(container: Container, log: Logger) {
  let service = services.get(container);
  if (!service) {
    service = new BriefService({
      repo: new DrizzleBriefRepository(container.db),
      intent: intentForBrief(container),
      blast: makeBlastModule(container).service,
      smartDiff: makeSmartDiffModule(container).service,
      specs: projectContextForBrief(container),
      tokenizer: container.tokenizer,
      llm: (provider) => container.llm(provider),
      resolveModel: (workspaceId) => resolveFeatureModel(container, workspaceId, 'risk_brief'),
      log,
    });
    services.set(container, service);
  }
  return { service };
}
