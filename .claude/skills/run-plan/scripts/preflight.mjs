#!/usr/bin/env node
// /run-plan preflight: checks a saved Development Plan before any agent runs, with the same rules as the
// planner's hand-back check (.claude/agents/hooks/planner-stop-check.mjs): the Spec line names an approved spec
// without [NEEDS CLARIFICATION] markers, every step covers ACs, every AC is covered or deferred, modifying steps
// have Anchors, Execution batches are complete. Prints the facts the orchestrator needs (spec, steps, batches,
// the plan's recommended execution mode) and exits 1 when the plan cannot be executed as is.
//
// Usage: node .claude/skills/run-plan/scripts/preflight.mjs <plan file>
import { readFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { checkPlanReport, planSteps, firstQuestion } from '../../../agents/hooks/planner-stop-check.mjs';
import { section, tables, cells } from '../../../agents/hooks/reviewer-stop-check.mjs';
import { specStatus } from '../../../agents/hooks/spec-creator-guard.mjs';
import { planSpecs, specCriteria, specLoader } from '../../../agents/hooks/lib/spec.mjs';

const norm = (x) => String(x ?? '').replace(/[*`]/g, '').trim();

/** The execution mode Q1 marks "(Recommended)": 'single' | 'multi' | null. */
export function recommendedMode(plan) {
  const q1 = firstQuestion(section(plan, 'Questions for the user'));
  const options = q1.split(/\s(?=[a-d]\)\s)/);
  const rec = options.find((o) => /\(Recommended\b/i.test(o)) ?? '';
  if (/multi[\s-]*agent/i.test(rec)) return 'multi';
  if (/single[\s-]*agent/i.test(rec)) return 'single';
  return null;
}

/** Rows of "Execution batches": [{ batch, steps, packages, after, parallel }]. */
export function batches(plan) {
  return tables(section(plan, 'Execution batches')).flatMap(({ header, rows }) => rows.map((r) => {
    const c = cells(r);
    const col = (re) => norm(c[header.findIndex((h) => re.test(h))] ?? '');
    return { batch: norm(c[0]), steps: col(/^steps?$/i), packages: col(/^packages?$/i), after: col(/^after$/i), parallel: col(/^parallel/i) };
  })).filter((b) => /^B\d+$/i.test(b.batch));
}

/** @returns {{ ok: boolean, lines: string[] }} */
export function preflight(plan, loadSpec) {
  const lines = [];
  const problems = checkPlanReport(plan, loadSpec);
  if (!/^#{1,3}\s*Development Plan\b/im.test(plan)) problems.unshift('Not a Development Plan (no "## Development Plan" heading).');
  for (const rel of planSpecs(plan).paths) {
    const md = loadSpec(rel);
    if (md !== null) lines.push(`Spec: ${rel} (Status ${specStatus(md) ?? 'none'}, ${specCriteria(md).length} ACs)`);
  }
  const steps = planSteps(plan).map((s) => s.id);
  const bs = batches(plan);
  lines.push(`Steps: ${steps.length} (${steps.join(', ')})`);
  lines.push(bs.length
    ? `Batches: ${bs.map((b) => `${b.batch}[${b.steps}${b.packages ? ` · ${b.packages}` : ''}${b.after && b.after !== '—' ? ` · after ${b.after}` : ''}${b.parallel && b.parallel !== '—' ? ` · ‖ ${b.parallel}` : ''}]`).join(' ')}`
    : 'Batches: none (one implementer run with every step)');
  lines.push(`Execution mode recommended by the plan: ${recommendedMode(plan) ?? 'unknown'}`);
  for (const p of problems) lines.push(`- ${p}`);
  lines.push(problems.length ? `PREFLIGHT: FAIL (${problems.length} problem(s): re-run implementation-planner with them)` : 'PREFLIGHT: PASS');
  return { ok: !problems.length, lines };
}

function main() {
  const file = process.argv[2];
  if (!file || !existsSync(file)) {
    console.error('usage: preflight.mjs <plan file>');
    process.exit(2);
  }
  const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..');
  const { ok, lines } = preflight(readFileSync(file, 'utf8'), specLoader(root));
  console.log(lines.join('\n'));
  process.exit(ok ? 0 : 1);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) main();
