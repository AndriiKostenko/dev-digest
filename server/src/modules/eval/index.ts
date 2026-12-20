import type { Container } from '../../platform/container.js';
import type { EvalLogger } from './ports.js';
import { makeEvalModule } from './module.js';

/**
 * Public API of the eval module. Only the boot reaper is used outside it:
 * `app.ts` awaits it next to the review reaper (AC-30).
 */
export async function reapInterruptedEvalRuns(container: Container, log: EvalLogger): Promise<number> {
  return makeEvalModule(container, log).service.reapInterrupted();
}
