import { describe, expect, it } from 'vitest';
import type { EvalRunMetrics, Finding } from '@devdigest/shared';
import { EVAL_FIXTURES } from '../src/db/seed-eval-cases.js';
import {
  AGENT_ID,
  FakeAgentSource,
  ScriptedLLMProvider,
  WS,
  agentConfig,
  finding,
  makeEvalService,
  promptOf,
  review,
} from './helpers/eval-fakes.js';

/**
 * V9 (AC-69): a scripted fake LLM keyed on the system prompt runs the curated
 * fixtures three times through the real service and scorer:
 *   baseline → exact findings on every must_find, nothing else;
 *   changed  → drops one must_find and adds one unexpected finding;
 *   bad      → off-range citations only, nothing on the must_find lines.
 */

const BASELINE = 'BASELINE: report security issues precisely.';
const CHANGED = 'CHANGED: also report missing input validation as WARNING.';
const BAD = 'BAD: only comment on code style; never report security issues.';

const DROPPED_CASE = 'ssrf-fetch-of-user-url';
const EXTRA_CASE = 'pure-refactor';

function fixtureFor(user: string) {
  const file = /\+\+\+ b\/(\S+)/.exec(user)?.[1];
  return EVAL_FIXTURES.find((c) => c.expectations.some((e) => e.file === file) || c.input_diff.includes(`+++ b/${file}`));
}

function exactFindings(name: string): Finding[] {
  const c = EVAL_FIXTURES.find((x) => x.name === name)!;
  return c.expectations
    .filter((e) => e.kind === 'must_find')
    .map((e) => finding(e.file, e.start_line, e.end_line ?? e.start_line, e.title));
}

const llm = new ScriptedLLMProvider((req) => {
  const { system, user } = promptOf(req);
  const c = fixtureFor(user);
  if (!c) return review([]);
  if (system.includes(BAD)) {
    const file = /\+\+\+ b\/(\S+)/.exec(user)![1]!;
    return review([finding(file, 400, 401, 'style nit far away')]);
  }
  if (system.includes(CHANGED)) {
    if (c.name === DROPPED_CASE) return review([]);
    if (c.name === EXTRA_CASE) return review([finding('src/utils/format.ts', 3, 3, 'missing input validation')]);
    return review(exactFindings(c.name));
  }
  return review(exactFindings(c.name));
});

async function runWithPrompt(
  service: ReturnType<typeof makeEvalService>['service'],
  agents: FakeAgentSource,
  prompt: string,
): Promise<EvalRunMetrics> {
  agents.config = agentConfig({ system_prompt: prompt });
  const run = await service.startRun(WS, AGENT_ID);
  await service.settled(run.id);
  const detail = await service.getRun(WS, run.id);
  expect(detail.status).toBe('completed');
  return detail.metrics!;
}

describe('eval sensitivity (V9)', () => {
  it('AC-69: the bad prompt lowers recall and passed cases; the changed prompt moves a metric', async () => {
    const agents = new FakeAgentSource();
    const { service } = makeEvalService({ llm, agents });
    for (const f of EVAL_FIXTURES) await service.createCase(WS, AGENT_ID, f);

    const baseline = await runWithPrompt(service, agents, BASELINE);
    const changed = await runWithPrompt(service, agents, CHANGED);
    const bad = await runWithPrompt(service, agents, BAD);

    expect(baseline).toMatchObject({ recall: 1, precision: 1, citation_accuracy: 1 });
    expect(baseline.cases_passed).toBe(EVAL_FIXTURES.length);

    expect(bad.recall).not.toBeNull();
    expect(bad.recall!).toBeLessThan(baseline.recall!);
    expect(bad.cases_passed).toBeLessThan(baseline.cases_passed);
    expect(bad.invalid_citations).toBe(EVAL_FIXTURES.length);

    const keys = ['recall', 'precision', 'citation_accuracy', 'cases_passed', 'unexpected'] as const;
    expect(keys.some((k) => baseline[k] !== changed[k])).toBe(true);
    expect(changed.recall!).toBeLessThan(baseline.recall!);
    expect(changed.unexpected).toBe(1);
  });
});
