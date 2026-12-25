import { describe, expect, it } from 'vitest';
import type { EvalCaseInput } from '@devdigest/shared';
import {
  AGENT_ID,
  ScriptedLLMProvider,
  WS,
  finding,
  makeEvalService,
  oneFileDiff,
  promptOf,
  review,
} from './helpers/eval-fakes.js';

/**
 * V5 (AC-19, AC-68): a run reads only the snapshot taken at start. The fake LLM
 * holds case 1; meanwhile case 1 is edited, case 2 deleted and case 3 created;
 * after release the results use the original diffs and expectations and still
 * include case 2, and case 3 never runs.
 */

function input(file: string, lines: string[], line: number): EvalCaseInput {
  return {
    name: `case-${file}`,
    input_diff: oneFileDiff(file, lines),
    input_meta: null,
    expectations: [{ kind: 'must_find', file, start_line: line }],
    notes: null,
  };
}

describe('eval run snapshot (V5)', () => {
  it('edits, deletes and creates during a run do not change what the run executes or scores', async () => {
    // The agent reports line 2 of whatever file it reviews.
    const llm = new ScriptedLLMProvider((req) => {
      const file = /\+\+\+ b\/(\S+)/.exec(promptOf(req).user)?.[1] ?? '';
      return review([finding(file, 2)]);
    });
    llm.hold('one.ts');
    const { service, repo } = makeEvalService({ llm });

    const one = await service.createCase(WS, AGENT_ID, input('one.ts', ['ORIGINAL_ONE_1', 'ORIGINAL_ONE_2'], 2));
    const two = await service.createCase(WS, AGENT_ID, input('two.ts', ['TWO_1', 'TWO_2'], 2));
    const versionAtStart = repo.versions.get(AGENT_ID);

    const run = await service.startRun(WS, AGENT_ID);
    expect(run.dataset_version).toBe(versionAtStart);
    await llm.parked;

    // While case 1 is held: edit it so the old expectation would now miss, delete case 2, add case 3.
    await service.updateCase(
      WS,
      one.id,
      input('one.ts', ['EDITED_1', 'EDITED_2', 'EDITED_3', 'EDITED_4', 'EDITED_5'], 5),
    );
    await service.deleteCase(WS, two.id);
    await service.createCase(WS, AGENT_ID, input('three.ts', ['THREE_1', 'THREE_2'], 1));

    llm.release();
    await service.settled(run.id);

    const detail = await service.getRun(WS, run.id);
    expect(detail.status).toBe('completed');
    expect(detail.dataset_version).toBe(versionAtStart);
    expect(detail.results.map((r) => r.case_name)).toEqual(['case-one.ts', 'case-two.ts']);
    // Original expectations (line 2) → matched; the edited one (line 5) would have missed.
    expect(detail.results[0]!.expectations).toEqual([
      { expectation: { kind: 'must_find', file: 'one.ts', start_line: 2 }, outcome: 'matched' },
    ]);
    expect(detail.results.every((r) => r.pass)).toBe(true);
    // Case 2 was deleted mid-run: its result stays, without the link.
    expect(detail.results[1]!.case_id).toBeNull();

    // The engine saw only the original diffs, and case 3 never ran.
    const users = llm.calls.map((c) => promptOf(c.req as never).user);
    expect(users).toHaveLength(2);
    expect(users.some((u) => u.includes('ORIGINAL_ONE_1'))).toBe(true);
    expect(users.some((u) => u.includes('EDITED_1'))).toBe(false);
    expect(users.some((u) => u.includes('THREE_1'))).toBe(false);
    expect(users.some((u) => u.includes('TWO_1'))).toBe(true);

    // The next run sees the edited dataset.
    const next = await service.startRun(WS, AGENT_ID);
    expect(next.dataset_version).toBeGreaterThan(versionAtStart!);
    expect(next.dataset_hash).not.toBe(run.dataset_hash);
    await service.settled(next.id);
  });
});
