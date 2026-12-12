import { FsCloneRoot } from '../../adapters/clone-root/index.js';
import type { Container } from '../../platform/container.js';
import { loadPromptTemplate, renderTemplate } from '../../platform/prompts.js';
import { resolveFeatureModel } from '../settings/index.js';
import {
  LINE_MAX_CHARS,
  MAX_CRITICAL_PATHS,
  MAX_FIRST_TASKS,
  MAX_READING_PATH,
  PROSE_MAX_CHARS,
} from './constants.js';
import type { Logger } from './ports.js';
import { DrizzleOnboardingRepository } from './repository.js';
import { OnboardingService } from './service.js';

/**
 * One OnboardingService per app: its single-flight map must be shared by every
 * request of that app (AC-21, server/INSIGHTS.md). Keyed on the Container, the
 * per-app root; a WeakMap lets a closed test app's service be collected.
 */
const services = new WeakMap<Container, OnboardingService>();

/**
 * Composition for the onboarding module: the only file that picks
 * implementations (repo-intel facade, clone-root adapter, prompt template).
 * routes.ts calls it once per app; tests build OnboardingService with fakes.
 */
export function makeOnboardingModule(container: Container, log: Logger) {
  let service = services.get(container);
  if (!service) {
    service = new OnboardingService({
      repo: new DrizzleOnboardingRepository(container.db),
      index: container.repoIntel,
      cloneRoot: new FsCloneRoot(),
      tokenizer: container.tokenizer,
      llm: (provider) => container.llm(provider),
      resolveModel: (workspaceId) => resolveFeatureModel(container, workspaceId, 'onboarding'),
      systemPrompt: async () =>
        renderTemplate(await loadPromptTemplate('onboarding.system.md'), {
          prose_max: String(PROSE_MAX_CHARS),
          line_max: String(LINE_MAX_CHARS),
          critical_max: String(MAX_CRITICAL_PATHS),
          reading_max: String(MAX_READING_PATH),
          tasks_max: String(MAX_FIRST_TASKS),
        }),
      log,
    });
    services.set(container, service);
  }
  return { service };
}
