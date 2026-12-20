import { parseUnifiedDiff } from '../../adapters/git/diff-parser.js';
import type { Container } from '../../platform/container.js';
import { preparePromptSkills } from '../skills/index.js';
import type { EvalAgentRun, EvalAgentSource, EvalLogger } from './ports.js';
import { DrizzleEvalRepository } from './repository.js';
import { EvalService } from './service.js';

/**
 * One EvalService per app: it tracks the runs it executes in the background, so
 * every request of an app must share it. Keyed on the Container (the per-app
 * root); a WeakMap lets a closed test app's service be collected.
 */
const services = new WeakMap<Container, EvalService>();

/**
 * Agents as an eval run needs them: the agent row mapped to `EvalAgentConfig`
 * and its enabled linked skills, prepared exactly as a live review does.
 */
function agentSource(container: Container): EvalAgentSource {
  const agents = container.agentsRepo;
  return {
    async exists(workspaceId, agentId) {
      return (await agents.getById(workspaceId, agentId)) !== undefined;
    },
    async load(workspaceId, agentId): Promise<EvalAgentRun | null> {
      const row = await agents.getById(workspaceId, agentId);
      if (!row) return null;
      const links = await agents.promptSkills(row.id);
      const prepared = preparePromptSkills(links, (text) => container.tokenizer.count(text));
      const byId = new Map(links.map((l) => [l.id, l]));
      return {
        config: {
          id: row.id,
          name: row.name,
          version: row.version,
          provider: row.provider,
          model: row.model,
          system_prompt: row.systemPrompt,
          strategy: row.strategy,
        },
        skills: prepared.used.map((u) => ({
          id: u.id,
          name: u.name,
          version: u.version,
          body: byId.get(u.id)?.body ?? '',
        })),
        skillBlocks: prepared.blocks,
      };
    },
  };
}

/**
 * Composition for the eval module: the only file that picks implementations
 * (Drizzle repository, diff parser, agents and skills reads, LLM factory).
 * routes.ts and the boot reaper call it; tests build EvalService with fakes.
 */
export function makeEvalModule(container: Container, log: EvalLogger) {
  let service = services.get(container);
  if (!service) {
    service = new EvalService({
      repo: new DrizzleEvalRepository(container.db),
      agents: agentSource(container),
      llm: (provider) => container.llm(provider),
      parseDiff: parseUnifiedDiff,
      log,
    });
    services.set(container, service);
  }
  return { service };
}
