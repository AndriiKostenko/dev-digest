import { afterEach, describe, expect, it, vi } from 'vitest';
import type { EvalCaseInput } from '@devdigest/shared';
import { EVAL_DIFF_MAX } from '@devdigest/shared';
import {
  AppError,
  ConfigError,
  ExternalServiceError,
  NotFoundError,
  ValidationError,
} from '../src/platform/errors.js';
import {
  AGENT_ID,
  FakeAgentSource,
  InMemoryEvalRepository,
  OTHER_WS,
  ScriptedLLMProvider,
  WS,
  agentConfig,
  finding,
  makeEvalService,
  oneFileDiff,
  promptOf,
  review,
} from './helpers/eval-fakes.js';

/**
 * EvalService (SPEC-05 S7) with in-memory fakes: run lifecycle, engine call shape,
 * per-case errors and deadlines, write order, drafts and case rules. No DB, no network.
 */

const LINES = ['const a = 1;', 'const b = 2;', 'const c = 3;', 'const d = 4;'];

function caseInput(file: string, over: Partial<EvalCaseInput> = {}): EvalCaseInput {
  return {
    name: `case-${file}`,
    input_diff: oneFileDiff(file, LINES),
    input_meta: { pr_title: `Change ${file}`, pr_body: `Body for ${file}` },
    expectations: [{ kind: 'must_find', file, start_line: 2, end_line: 2 }],
    notes: null,
    ...over,
  };
}

/** The file a request reviews (each test diff has one file). */
function fileOf(user: string): string {
  return /\+\+\+ b\/(\S+)/.exec(user)?.[1] ?? '';
}

async function seedCases(repo: InMemoryEvalRepository, files: string[]) {
  for (const f of files) await repo.createCase(WS, AGENT_ID, caseInput(f), 'manual');
}

afterEach(() => {
  vi.useRealTimers();
});

describe('EvalService runs', () => {
  it('AC-17, AC-31 (V4): returns a running run, then one engine call per case and none while scoring', async () => {
    const llm = new ScriptedLLMProvider((req) => review([finding(fileOf(promptOf(req).user), 2)]));
    const { service, repo } = makeEvalService({ llm });
    await seedCases(repo, ['a.ts', 'b.ts', 'c.ts']);

    const run = await service.startRun(WS, AGENT_ID);
    expect(run.status).toBe('running');
    expect(run.progress).toEqual({ done: 0, total: 3 });
    await service.settled(run.id);

    expect(llm.calls.filter((c) => c.method === 'completeStructured')).toHaveLength(3);
    expect(llm.calls.every((c) => c.method === 'completeStructured')).toBe(true);
    const detail = await service.getRun(WS, run.id);
    expect(detail.status).toBe('completed');
    expect(detail.metrics).toMatchObject({ recall: 1, precision: 1, cases_passed: 3, cases_scored: 3 });
    expect(detail.cost_usd).toBeCloseTo(0.006);
    expect(detail.cost_complete).toBe(true);
    expect(detail.progress).toEqual({ done: 3, total: 3 });
  });

  it('AC-22: a missing provider key fails the run before any case runs', async () => {
    const llm = new ScriptedLLMProvider(() => review([]));
    const { service, repo } = makeEvalService({
      llm: async () => {
        throw new ConfigError('OpenRouter API key is not configured');
      },
    });
    await seedCases(repo, ['a.ts']);
    const run = await service.startRun(WS, AGENT_ID);
    await service.settled(run.id);
    const detail = await service.getRun(WS, run.id);
    expect(detail.status).toBe('failed');
    expect(detail.error).toBe('OpenRouter API key is not configured');
    expect(detail.results).toEqual([]);
    expect(llm.calls).toHaveLength(0);
  });

  it('AC-28, AC-29: a case that exceeds the 120 s deadline is an error result and the run is partial', async () => {
    vi.useFakeTimers();
    const llm = new ScriptedLLMProvider((req) => review([finding(fileOf(promptOf(req).user), 2)]));
    llm.hold('b.ts');
    const { service, repo } = makeEvalService({ llm });
    await seedCases(repo, ['a.ts', 'b.ts']);

    const run = await service.startRun(WS, AGENT_ID);
    await llm.parked;
    await vi.advanceTimersByTimeAsync(120_000);
    await service.settled(run.id);

    const detail = await service.getRun(WS, run.id);
    expect(detail.status).toBe('partial');
    const b = detail.results.find((r) => r.case_name === 'case-b.ts')!;
    expect(b.status).toBe('error');
    expect(b.error).toMatch(/timed out after 120 s/);
    expect(detail.metrics).toMatchObject({ cases_scored: 1, cases_errored: 1, cases_total: 2 });
    // The aborted call got the signal.
    const req = llm.calls.find((c) => fileOf(promptOf(c.req as never).user) === 'b.ts')!.req as { signal?: AbortSignal };
    expect(req.signal?.aborted).toBe(true);
    expect(detail.cost_complete).toBe(false);
  });

  it('AC-28, AC-29: a failing case does not stop the run; all failing → failed', async () => {
    const failB = new ScriptedLLMProvider((req) => {
      const file = fileOf(promptOf(req).user);
      if (file === 'b.ts') throw new Error('upstream 500: {"internal":"db-host-10.0.0.5"}');
      return review([finding(file, 2)]);
    });
    const log = { info: vi.fn(), warn: vi.fn() };
    const one = makeEvalService({ llm: failB, log });
    await seedCases(one.repo, ['a.ts', 'b.ts', 'c.ts']);
    const r1 = await one.service.startRun(WS, AGENT_ID);
    await one.service.settled(r1.id);
    const d1 = await one.service.getRun(WS, r1.id);
    expect(d1.status).toBe('partial');
    expect(d1.results.map((r) => r.status)).toEqual(['scored', 'error', 'scored']);
    // The raw upstream message stays in the server log; the client gets a fixed reason.
    expect(d1.results[1]!.error).toBe('review failed');
    expect(JSON.stringify(d1)).not.toContain('db-host');
    expect(log.warn).toHaveBeenCalledWith(
      expect.objectContaining({
        runId: r1.id,
        caseId: d1.results[1]!.case_id,
        err: 'upstream 500: {"internal":"db-host-10.0.0.5"}',
      }),
      'eval: case failed',
    );

    const failAll = new ScriptedLLMProvider(() => {
      throw new Error('boom');
    });
    const all = makeEvalService({ llm: failAll });
    await seedCases(all.repo, ['a.ts', 'b.ts']);
    const r2 = await all.service.startRun(WS, AGENT_ID);
    await all.service.settled(r2.id);
    expect((await all.service.getRun(WS, r2.id)).status).toBe('failed');
  });

  it('AC-25, AC-26: each result is stored before progress, and metrics before the terminal status', async () => {
    const llm = new ScriptedLLMProvider((req) => review([finding(fileOf(promptOf(req).user), 2)]));
    const { service, repo } = makeEvalService({ llm });
    await seedCases(repo, ['a.ts', 'b.ts']);
    const run = await service.startRun(WS, AGENT_ID);
    await service.settled(run.id);

    const w = repo.writes.filter((x) => x.includes(run.id));
    expect(w.indexOf(`result:${run.id}:0`)).toBeLessThan(w.indexOf(`progress:${run.id}`));
    expect(w.at(-2)).toBe(`metrics:${run.id}`);
    expect(w.at(-1)).toBe(`status:${run.id}:completed`);
    expect(w.filter((x) => x.startsWith('result:'))).toHaveLength(2);
  });

  it('AC-23, AC-41: the engine gets prompt, model, skills, the case diff and PR meta, and no other context', async () => {
    const llm = new ScriptedLLMProvider(() => review([finding('a.ts', 2), finding('a.ts', 40)]));
    const agents = new FakeAgentSource(agentConfig({ system_prompt: 'PROMPT-UNDER-TEST', model: 'm-1' }), [
      { id: 's1', name: 'Secrets skill', version: 2, body: 'Look for SKILL-BODY-MARKER.' },
    ]);
    const { service, repo } = makeEvalService({ llm, agents });
    await seedCases(repo, ['a.ts']);
    const run = await service.startRun(WS, AGENT_ID);
    await service.settled(run.id);

    const call = llm.calls[0]!.req as { model: string; signal?: AbortSignal };
    const { system, user } = promptOf(call as never);
    expect(call.model).toBe('m-1');
    expect(call.signal).toBeInstanceOf(AbortSignal);
    expect(system).toContain('PROMPT-UNDER-TEST');
    expect(system).toContain('SKILL-BODY-MARKER');
    expect(user).toContain('+const b = 2;');
    expect(user).toContain('Body for a.ts');
    expect(user).toContain('Change a.ts');
    for (const absent of ['## Project context', '## Derived intent', '## Repo skeleton', '## Relevant memory', '## Callers of changed symbols']) {
      expect(system + user).not.toContain(absent);
    }

    // The line-40 finding is outside the diff: dropped by grounding, an invalid citation, never matched.
    const detail = await service.getRun(WS, run.id);
    const r = detail.results[0]!;
    expect(r.findings).toHaveLength(1);
    expect(r.invalid_citations).toBe(1);
    expect(r.dropped).toEqual([expect.objectContaining({ file: 'a.ts', start_line: 40 })]);
    expect(detail.config.skills).toEqual([expect.objectContaining({ id: 's1', version: 2 })]);
  });

  it('runs at most 2 cases at the same time', async () => {
    let active = 0;
    let peak = 0;
    const llm = new ScriptedLLMProvider(async (req) => {
      active += 1;
      peak = Math.max(peak, active);
      await new Promise((r) => setTimeout(r, 5));
      active -= 1;
      return review([finding(fileOf(promptOf(req).user), 2)]);
    });
    const { service, repo } = makeEvalService({ llm });
    await seedCases(repo, ['a.ts', 'b.ts', 'c.ts', 'd.ts', 'e.ts']);
    const run = await service.startRun(WS, AGENT_ID);
    await service.settled(run.id);
    expect(peak).toBe(2);
    expect((await service.getRun(WS, run.id)).results).toHaveLength(5);
  });

  it('AC-27: an unknown case cost makes the run cost incomplete', async () => {
    const llm = new ScriptedLLMProvider((req) => review([finding(fileOf(promptOf(req).user), 2)]));
    llm.costUsd = null;
    const { service, repo } = makeEvalService({ llm });
    await seedCases(repo, ['a.ts']);
    const run = await service.startRun(WS, AGENT_ID);
    await service.settled(run.id);
    expect((await service.getRun(WS, run.id)).cost_complete).toBe(false);
  });

  it('AC-20, AC-21: no cases → eval_no_cases; an active run → eval_run_active naming it', async () => {
    const llm = new ScriptedLLMProvider(() => review([]));
    llm.hold('a.ts');
    const { service, repo } = makeEvalService({ llm });
    await expect(service.startRun(WS, AGENT_ID)).rejects.toMatchObject({ code: 'eval_no_cases' });
    expect(repo.runs.size).toBe(0);

    await seedCases(repo, ['a.ts']);
    const first = await service.startRun(WS, AGENT_ID);
    const second = service.startRun(WS, AGENT_ID);
    await expect(second).rejects.toBeInstanceOf(AppError);
    await expect(second).rejects.toMatchObject({ code: 'eval_run_active' });
    await expect(second).rejects.toThrow(first.id);
    llm.release();
    await service.settled(first.id);
  });

  it('a persistence failure mid-run (agent deleted) is logged, not thrown', async () => {
    const llm = new ScriptedLLMProvider(() => review([]));
    llm.hold('a.ts');
    const { service, repo } = makeEvalService({ llm });
    await seedCases(repo, ['a.ts']);
    const run = await service.startRun(WS, AGENT_ID);
    await llm.parked;
    repo.runs.delete(run.id); // cascade from the agent delete
    llm.release();
    await expect(service.settled(run.id)).resolves.toBeUndefined();
  });

  it('another workspace sees 404 for the agent, its runs and cases', async () => {
    const llm = new ScriptedLLMProvider(() => review([]));
    const { service, repo } = makeEvalService({ llm });
    await seedCases(repo, ['a.ts']);
    const run = await service.startRun(WS, AGENT_ID);
    await service.settled(run.id);
    await expect(service.startRun(OTHER_WS, AGENT_ID)).rejects.toBeInstanceOf(NotFoundError);
    await expect(service.listRuns(OTHER_WS, AGENT_ID)).rejects.toBeInstanceOf(NotFoundError);
    await expect(service.getRun(OTHER_WS, run.id)).rejects.toBeInstanceOf(NotFoundError);
    await expect(service.listCases(OTHER_WS, AGENT_ID)).rejects.toBeInstanceOf(NotFoundError);
  });

  it('reapInterrupted fails running runs', async () => {
    const llm = new ScriptedLLMProvider(() => review([]));
    llm.hold('a.ts');
    const { service, repo } = makeEvalService({ llm });
    await seedCases(repo, ['a.ts']);
    await service.startRun(WS, AGENT_ID);
    expect(await service.reapInterrupted()).toBe(1);
    llm.release();
  });

  it('AC-28: case error reasons are fixed strings, except the deadline and config errors', async () => {
    const reasons: Record<string, Error> = {
      'a.ts': new ExternalServiceError('Anthropic structured output failed schema validation'),
      'b.ts': new Error('OpenRouter structured output failed schema validation for review'),
      'c.ts': new ExternalServiceError('Anthropic 529: {"type":"overloaded_error","request_id":"req_secret"}'),
      'd.ts': new ConfigError('OpenRouter API key is not configured'),
    };
    const llm = new ScriptedLLMProvider((req) => {
      throw reasons[fileOf(promptOf(req).user)]!;
    });
    const { service, repo } = makeEvalService({ llm });
    await seedCases(repo, Object.keys(reasons));
    const run = await service.startRun(WS, AGENT_ID);
    await service.settled(run.id);
    const detail = await service.getRun(WS, run.id);
    expect(detail.results.map((r) => r.error)).toEqual([
      'model output could not be parsed',
      'model output could not be parsed',
      'model call failed',
      'OpenRouter API key is not configured',
    ]);
  });

  it('a late finish after the reaper keeps the run failed with null metrics', async () => {
    const llm = new ScriptedLLMProvider((req) => review([finding(fileOf(promptOf(req).user), 2)]));
    llm.hold('a.ts');
    const { service, repo } = makeEvalService({ llm });
    await seedCases(repo, ['a.ts']);
    const run = await service.startRun(WS, AGENT_ID);
    await llm.parked;
    expect(await service.reapInterrupted()).toBe(1);
    llm.release();
    await service.settled(run.id);

    const detail = await service.getRun(WS, run.id);
    expect(detail.status).toBe('failed');
    expect(detail.error).toBe('interrupted by server restart');
    expect(detail.metrics).toBeNull();
    expect(detail.cost_usd).toBeNull();
    expect(repo.writes).not.toContain(`metrics:${run.id}`);
  });
});

describe('EvalService cases and drafts', () => {
  const FINDING_ID = '44444444-4444-4444-8444-444444444444';
  const PATCH = '@@ -0,0 +1,2 @@\n+const k = "demo_live_abc";\n+use(k);';

  function withSource(over: { accepted?: boolean; agent?: null; filePatch?: string | null } = {}) {
    const llm = new ScriptedLLMProvider(() => review([]));
    const made = makeEvalService({ llm });
    made.repo.draftSources.set(FINDING_ID, {
      workspaceId: WS,
      finding: {
        id: FINDING_ID,
        file: 'src/key.ts',
        start_line: 1,
        end_line: 1,
        severity: 'CRITICAL',
        category: 'security',
        title: 'Hard-coded key',
        accepted: over.accepted ?? true,
        dismissed: false,
      },
      agent: over.agent === null ? null : { id: AGENT_ID, name: 'Security Reviewer' },
      prTitle: 'Add key',
      prBody: null,
      filePatch: over.filePatch === undefined ? PATCH : over.filePatch,
      existingCaseId: null,
    });
    return made;
  }

  it('AC-3: a draft from an accepted finding persists nothing', async () => {
    const { service, repo } = withSource();
    const draft = await service.draftFromFinding(WS, FINDING_ID);
    expect(draft.case.expectations[0]).toMatchObject({ kind: 'must_find', file: 'src/key.ts', start_line: 1 });
    expect(draft.agent_id).toBe(AGENT_ID);
    expect(repo.cases).toHaveLength(0);
  });

  it('AC-7: no agent or no file patch → eval_draft_unavailable; unknown finding → 404; undecided → 422', async () => {
    await expect(withSource({ agent: null }).service.draftFromFinding(WS, FINDING_ID)).rejects.toMatchObject({
      code: 'eval_draft_unavailable',
    });
    await expect(withSource({ filePatch: null }).service.draftFromFinding(WS, FINDING_ID)).rejects.toMatchObject({
      code: 'eval_draft_unavailable',
    });
    await expect(withSource().service.draftFromFinding(OTHER_WS, FINDING_ID)).rejects.toBeInstanceOf(NotFoundError);
    await expect(withSource({ accepted: false }).service.draftFromFinding(WS, FINDING_ID)).rejects.toBeInstanceOf(
      ValidationError,
    );
  });

  it('AC-7: a file patch over the eval diff limit → eval_draft_unavailable naming the file', async () => {
    const huge = `@@ -1,1 +1,1 @@\n+${'x'.repeat(EVAL_DIFF_MAX)}`;
    await expect(withSource({ filePatch: huge }).service.draftFromFinding(WS, FINDING_ID)).rejects.toMatchObject({
      code: 'eval_draft_unavailable',
      message: expect.stringContaining('src/key.ts'),
    });
  });

  it('AC-9: a second draft of the same finding names the existing case', async () => {
    const { service } = withSource();
    const draft = await service.draftFromFinding(WS, FINDING_ID);
    const created = await service.createCase(WS, AGENT_ID, draft.case);
    expect(created.source).toBe('finding');
    expect((await service.draftFromFinding(WS, FINDING_ID)).existing_case_id).toBe(created.id);
  });

  it('AC-14: a must_find outside the hunks is rejected on create and update; a manual case is saved', async () => {
    const llm = new ScriptedLLMProvider(() => review([]));
    const { service, repo } = makeEvalService({ llm });
    const bad = caseInput('a.ts', { expectations: [{ kind: 'must_find', file: 'a.ts', start_line: 30 }] });
    await expect(service.createCase(WS, AGENT_ID, bad)).rejects.toBeInstanceOf(ValidationError);
    const ok = await service.createCase(WS, AGENT_ID, caseInput('a.ts'));
    expect(ok.source).toBe('manual');
    await expect(service.updateCase(WS, ok.id, bad)).rejects.toBeInstanceOf(ValidationError);
    expect(repo.versions.get(AGENT_ID)).toBe(1);
    await expect(service.updateCase(WS, '00000000-0000-4000-8000-000000000000', caseInput('a.ts'))).rejects.toBeInstanceOf(
      NotFoundError,
    );
    await service.deleteCase(WS, ok.id);
    await expect(service.getCase(WS, ok.id)).rejects.toBeInstanceOf(NotFoundError);
    await expect(service.deleteCase(WS, ok.id)).rejects.toBeInstanceOf(NotFoundError);
  });
});
