import { describe, expect, it, vi } from 'vitest';
import type { EvalCaseInput, EvalRunConfig } from '@devdigest/shared';
import type * as t from '../src/db/schema.js';
import { parseExpectations, rowToCase, rowToSnapshotSource } from '../src/modules/eval/repository/case.repo.js';
import { rowToSummary, rowsToSummaries, toSnapshot } from '../src/modules/eval/repository/run.repo.js';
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
 * Eval repository row mapping, hermetic (plain row objects, no DB): stored
 * expectations that no longer parse mark the case invalid for a run (the run
 * records it as an error), and an unreadable run row is left out of lists
 * instead of failing them.
 */

type CaseRow = typeof t.evalCases.$inferSelect;
type RunRow = typeof t.evalRuns.$inferSelect;

const AT = new Date('2026-12-01T00:00:00Z');

function caseRow(over: Partial<CaseRow> = {}): CaseRow {
  return {
    id: '00000000-0000-4000-8000-00000000c001',
    workspaceId: WS,
    ownerKind: 'agent',
    ownerId: AGENT_ID,
    name: 'case-a.ts',
    inputDiff: oneFileDiff('a.ts', ['const a = 1;', 'const b = 2;']),
    inputFiles: null,
    inputMeta: null,
    expectedOutput: [{ kind: 'must_find', file: 'a.ts', start_line: 2, end_line: 2 }],
    notes: null,
    source: 'manual',
    sourceFindingId: null,
    createdAt: AT,
    updatedAt: AT,
    ...over,
  };
}

const CONFIG: EvalRunConfig = {
  agent_id: AGENT_ID,
  agent_name: 'Agent',
  agent_version: 1,
  provider: 'openrouter',
  model: 'm',
  system_prompt: 'p',
  prompt_sha256: 'a'.repeat(64),
  strategy: 'single-pass',
  skills: [],
};

function runRow(id: string, over: Partial<RunRow> = {}): RunRow {
  return {
    id,
    ranAt: AT,
    recall: null,
    precision: null,
    citationAccuracy: null,
    durationMs: null,
    costUsd: null,
    workspaceId: WS,
    agentId: AGENT_ID,
    status: 'completed',
    config: CONFIG,
    datasetVersion: 1,
    datasetHash: 'h'.repeat(64),
    metrics: null,
    costComplete: true,
    progressDone: 1,
    progressTotal: 1,
    finishedAt: AT,
    error: null,
    ...over,
  };
}

describe('eval case rows: stored expectations', () => {
  it('valid stored expectations parse and do not mark the snapshot invalid', () => {
    const source = rowToSnapshotSource(caseRow());
    expect(source.expectationsInvalid).toBe(false);
    expect(source.value.expectations).toHaveLength(1);
    expect(toSnapshot(source)).not.toHaveProperty('expectations_invalid');
  });

  it('expectations that fail to parse are not silently dropped: the snapshot is marked invalid', () => {
    const row = caseRow({ expectedOutput: [{ kind: 'must_find', file: 'a.ts' }] }); // no start_line
    expect(parseExpectations(row.expectedOutput)).toBeNull();
    // The case list still loads (no 500) ...
    expect(rowToCase(row).expectations).toEqual([]);
    // ... and a run snapshot carries the flag.
    const source = rowToSnapshotSource(row);
    expect(source.expectationsInvalid).toBe(true);
    expect(toSnapshot(source).expectations_invalid).toBe(true);
  });

  it('a run records a case with invalid stored expectations as an error result, without calling the model', async () => {
    const llm = new ScriptedLLMProvider((req) => {
      const file = /\+\+\+ b\/(\S+)/.exec(promptOf(req).user)?.[1] ?? '';
      return review([finding(file, 2)]);
    });
    const { service, repo } = makeEvalService({ llm });
    const input = (file: string): EvalCaseInput => ({
      name: `case-${file}`,
      input_diff: oneFileDiff(file, ['const a = 1;', 'const b = 2;']),
      input_meta: null,
      expectations: [{ kind: 'must_find', file, start_line: 2, end_line: 2 }],
      notes: null,
    });
    await repo.createCase(WS, AGENT_ID, input('a.ts'), 'manual');
    await repo.createCase(WS, AGENT_ID, input('b.ts'), 'manual');
    // The Drizzle repository sets the flag at run start; the fake marks case b in the loaded snapshot.
    const load = repo.loadSnapshot.bind(repo);
    vi.spyOn(repo, 'loadSnapshot').mockImplementation(async (runId) => {
      const snap = await load(runId);
      if (snap) snap.cases[1]!.snapshot.expectations_invalid = true;
      return snap;
    });

    const run = await service.startRun(WS, AGENT_ID);
    await service.settled(run.id);

    const detail = await service.getRun(WS, run.id);
    expect(detail.results.map((r) => r.status)).toEqual(['scored', 'error']);
    expect(detail.results[1]!.error).toBe('stored expectations are invalid');
    expect(detail.results[1]!.pass).toBeNull();
    expect(llm.calls.filter((c) => c.method === 'completeStructured')).toHaveLength(1);
    expect(detail.status).toBe('partial');
  });
});

describe('eval run rows: list mapping', () => {
  it('a row whose stored config or status no longer parses is left out; the others still list', () => {
    const rows = [
      runRow('00000000-0000-4000-8000-00000000r001'),
      runRow('00000000-0000-4000-8000-00000000r002', { config: { agent_name: 'broken' } }),
      runRow('00000000-0000-4000-8000-00000000r003', { status: 'exploded' as RunRow['status'] }),
      runRow('00000000-0000-4000-8000-00000000r004', { status: 'running', finishedAt: null }),
    ];
    const summaries = rowsToSummaries(rows);
    expect(summaries.map((s) => s.id)).toEqual([
      '00000000-0000-4000-8000-00000000r001',
      '00000000-0000-4000-8000-00000000r004',
    ]);
    expect(summaries[0]).toMatchObject({ agent_name: 'Agent', status: 'completed', model: 'm' });
  });

  it('a single unreadable row maps to null instead of throwing', () => {
    expect(rowToSummary(runRow('00000000-0000-4000-8000-00000000r005', { config: null }))).toBeNull();
  });
});
