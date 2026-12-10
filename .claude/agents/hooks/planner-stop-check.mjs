#!/usr/bin/env node
// Plan check for the `implementation-planner` subagent. Wired twice: PreToolUse SubagentHandback (blocks delivery,
// so the agent can still fix the plan) and Stop (plain-text endings). After a delivered hand-back it does nothing
// (lib/hook-input.mjs). Checks the shape of the plan, not its judgement. The planner answers how, not what:
//   - no "Requirements check": clarifying requirements is the spec-creator's job;
//   - the `Spec:` line names specs that exist, are `Status: approved` (or implemented, for a fix), have numbered
//     `**AC-N**` criteria and no `[NEEDS CLARIFICATION]` marker; or it says `none — technical (<reason>)`;
//   - every step **S<n>** has `- Covers: AC-1, AC-3` (`SPEC-07/AC-1` with several specs) naming ACs of those
//     specs, or `- Covers: technical — <reason>`; every AC of the spec is covered by a step or named on a
//     `Deferred:` line; a plan with a spec has an "AC coverage" section;
//   - every step that modifies existing files has `- Anchors:` with at least one path:line (where to change and
//     which pattern to copy), so the implementer reads ranges instead of exploring again;
//   - a plan with more than BATCH_MIN steps has "Execution batches": every step in exactly one batch, and
//     batches that run in parallel touch disjoint packages (the finish check typechecks whole packages);
//   - a "Questions for the user" section exists and its first question is the execution mode: it offers both
//     single-agent and multi-agent and marks one option "(Recommended)".
// A "Spec needed" answer is exempt. Fails open when the report is missing, and stops blocking after
// MAX_BLOCKS (lib/stop-state.mjs).
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { readTranscript, hookReport, afterHandback } from './lib/hook-input.mjs';
import { MAX_BLOCKS, stateFile, readBlocks, writeBlocks } from './lib/stop-state.mjs';
import { section, tables, cells } from './reviewer-stop-check.mjs';
import { clarificationMarkers } from './spec-creator-stop-check.mjs';
import { specStatus } from './spec-creator-guard.mjs';
import { planSpecs, specCriteria, specKey, specLoader } from './lib/spec.mjs';

export { planSpecs };

const EARLY_EXIT = /^\s*#{0,3}\s*Spec needed\b/im;
const LOC = /[\w./@[\]()-]+\.[A-Za-z]{1,5}:\d+/;
export const BATCH_MIN = 3;
const PACKAGES = ['contracts', 'server', 'client', 'reviewer-core', 'mcp', 'e2e'];
const STEP = /^\s*\*\*S(\d+)\b/;
const ITEM = /^\s*(?:\d+[.)]|[-*]?\s*\**Q\d+\b)/;

const hasSection = (text, heading) =>
  String(text ?? '').split('\n').some((l) => new RegExp(`^#{2,3}\\s+${heading}\\b`, 'i').test(l));

/** Text of the first list item (numbered or `Q1`) in `text`, up to the next item. */
export function firstQuestion(text) {
  const lines = String(text ?? '').split('\n');
  const start = lines.findIndex((l) => ITEM.test(l));
  if (start < 0) return '';
  const out = [lines[start]];
  for (let i = start + 1; i < lines.length && !ITEM.test(lines[i]); i++) out.push(lines[i]);
  return out.join('\n');
}

/** Steps `**S<n> …**` with the text of their block (up to the next step or heading). */
export function planSteps(report) {
  const out = [];
  for (const l of String(report ?? '').split('\n')) {
    const m = l.match(STEP);
    if (m) out.push({ id: `S${m[1]}`, body: [] });
    else if (/^#{2,3}\s/.test(l)) out.push(null);
    else if (out.at(-1)) out.at(-1).body.push(l);
  }
  return out.filter(Boolean).map((st) => ({ id: st.id, body: st.body.join('\n') }));
}

/**
 * @param loadSpec (rel) => spec text, or null when the file does not exist
 * @returns {string[]} problems
 */
export function checkPlanReport(report, loadSpec = () => null) {
  const problems = [];
  if (hasSection(report, 'Requirements check')) {
    problems.push('Remove "Requirements check": the planner does not clarify requirements. A spec problem that blocks the design is a "## Spec needed" answer; anything else is a [SPEC] risk.');
  }
  problems.push(...checkSpecGate(report, loadSpec));
  problems.push(...checkAnchors(report), ...checkBatches(report));
  if (!hasSection(report, 'Questions for the user')) {
    problems.push('Missing "### Questions for the user". Q1 must ask the execution mode (single agent vs multi-agent).');
    return problems;
  }
  const q1 = firstQuestion(section(report, 'Questions for the user'));
  if (!q1) {
    problems.push('"Questions for the user" has no numbered question. Q1 must ask the execution mode.');
    return problems;
  }
  if (!/execution mode/i.test(q1)) problems.push('Q1 must be the execution mode question ("Execution mode? …").');
  if (!/single[\s-]*agent/i.test(q1) || !/multi[\s-]*agent/i.test(q1)) {
    problems.push('Q1 must offer both options: "Single agent" and "Multi-agent".');
  }
  if (!/\(Recommended\b/i.test(q1)) problems.push('Q1 must mark the recommended mode with "(Recommended)".');
  return problems;
}

/** Steps that modify existing files name where (path:line) on an `Anchors:` line. */
export function checkAnchors(report) {
  const p = [];
  for (const st of planSteps(report)) {
    const files = st.body.match(/^\s*[-*]\s*\**Files\**:\**(.*)$/im)?.[1] ?? '';
    if (!/\bmodify\b/i.test(files)) continue;
    const anchors = st.body.match(/^\s*[-*]\s*\**Anchors\**:\**(.*)$/im)?.[1] ?? '';
    if (!LOC.test(anchors)) p.push(`${st.id}: modifies existing files, so add "- Anchors: \`path:line\` — <what is there / insert point / pattern to copy>".`);
  }
  return p;
}

const norm = (x) => String(x).replace(/[*`]/g, '').trim();
const ids = (text, re) => [...String(text).matchAll(re)].map((m) => m[0].toUpperCase());

/** Plans with more than BATCH_MIN steps split them into implementer runs ("Execution batches"). */
export function checkBatches(report) {
  const steps = planSteps(report).map((st) => st.id);
  if (steps.length <= BATCH_MIN) return [];
  const text = section(report, 'Execution batches');
  const rows = tables(text).flatMap(({ header, rows: rs }) => rs.map((r) => ({ header, c: cells(r) }))).filter(({ c }) => /^B\d+$/i.test(norm(c[0])));
  if (!rows.length) {
    return [`${steps.length} steps: add "### Execution batches" (| Batch | Steps | Packages | After | Parallel with |) so each implementer run gets a few steps and a short context.`];
  }
  const p = [];
  const col = (header, c, re) => { const i = header.findIndex((h) => re.test(norm(h))); return i >= 0 ? norm(c[i] ?? '') : ''; };
  const owner = new Map();
  const batches = new Map();
  for (const { header, c } of rows) {
    const b = norm(c[0]).toUpperCase();
    const st = ids(col(header, c, /^steps?$/i), /\bS\d+\b/gi);
    const pkgs = PACKAGES.filter((k) => new RegExp(`\\b${k}\\b`, 'i').test(col(header, c, /^packages?$/i)));
    batches.set(b, { pkgs, parallel: ids(col(header, c, /^parallel/i), /\bB\d+\b/gi) });
    for (const s of st) {
      if (owner.has(s)) p.push(`${s} is in ${owner.get(s)} and ${b}: put each step in exactly one batch.`);
      else owner.set(s, b);
    }
  }
  const unbatched = steps.filter((s) => !owner.has(s));
  if (unbatched.length) p.push(`Execution batches miss step(s): ${unbatched.join(', ')}.`);
  const seen = new Set();
  for (const [b, { pkgs, parallel }] of batches) {
    for (const o of parallel) {
      const other = batches.get(o);
      const pair = [b, o].sort().join('|');
      if (!other || o === b || seen.has(pair)) continue;
      seen.add(pair);
      const shared = pkgs.filter((k) => other.pkgs.includes(k));
      if (shared.length) p.push(`${b} and ${o} run in parallel but both touch ${shared.join(', ')}: parallel batches need disjoint packages (the finish check typechecks whole packages).`);
    }
  }
  return p;
}

/** Spec gate, per-step Covers and AC coverage. */
export function checkSpecGate(report, loadSpec) {
  const p = [];
  const spec = planSpecs(report);
  const gate = (why) => p.push(`${why} Do not plan it: return "## Spec needed" so the main session runs spec-creator.`);
  if (!spec.line || (!spec.paths.length && !spec.technical)) {
    p.push('The "Spec:" line must name the approved spec (`<module>/specs/SPEC-NN-<slug>.md`), or say `none — technical (<reason>)` for a change with no visible behaviour.');
    return p;
  }
  const acs = new Map(); // "SPEC-07" → AC numbers
  for (const rel of spec.paths) {
    const md = loadSpec(rel);
    if (md === null) { p.push(`Spec ${rel} does not exist.`); continue; }
    const status = specStatus(md) ?? '';
    if (!/^(approved|implemented)\b/.test(status)) gate(`Spec ${rel} has Status "${status || 'none'}", not approved.`);
    const markers = clarificationMarkers(md);
    if (markers.length) gate(`Spec ${rel} still has ${markers.length} [NEEDS CLARIFICATION] marker(s).`);
    const ns = specCriteria(md).map((c) => c.n);
    if (!ns.length) gate(`Spec ${rel} has no numbered **AC-N** criteria (an older spec): spec-creator writes a SPEC that supersedes it.`);
    acs.set(specKey(rel.match(/SPEC-(\d+)/i)?.[1] ?? 0), { rel, ns });
  }
  const multi = acs.size > 1;
  const covered = new Set();
  const steps = planSteps(report);
  if (!steps.length) p.push('No steps: write them as "**S1 [module] <title>**".');
  for (const st of steps) {
    const covers = st.body.match(/^\s*[-*]\s*\**Covers\**:\**[ \t]*(.*)$/im)?.[1]?.trim();
    if (!covers) { p.push(`${st.id}: add "- Covers: AC-n, …" (or "- Covers: technical — <reason>").`); continue; }
    const refs = [...covers.matchAll(/(?:SPEC-(\d+)\/)?AC-(\d+)/gi)];
    if (!refs.length) {
      if (!/^technical\b\s*[—–:-]\s*\S/i.test(covers)) p.push(`${st.id}: Covers must list AC IDs, or "technical — <reason>".`);
      continue;
    }
    if (spec.technical) { p.push(`${st.id}: covers ${refs.map((r) => r[0]).join(', ')}, but the plan has no spec.`); continue; }
    for (const r of refs) {
      if (multi && !r[1]) { p.push(`${st.id}: with several specs write "SPEC-NN/AC-n", not "${r[0]}".`); continue; }
      const key = r[1] ? specKey(r[1]) : [...acs.keys()][0];
      const entry = acs.get(key);
      if (!entry) { p.push(`${st.id}: ${r[0]} names a spec that is not on the Spec line.`); continue; }
      if (entry.ns.length && !entry.ns.includes(Number(r[2]))) p.push(`${st.id}: ${r[0]} does not exist in ${entry.rel}.`);
      covered.add(`${key}/AC-${Number(r[2])}`);
    }
  }
  if (spec.paths.length && !hasSection(report, 'AC coverage')) p.push('Missing "### AC coverage" (AC → steps → Verify kind → tests).');
  const deferred = [...String(report).matchAll(/^.*\bDeferred:.*$/gim)].map((m) => m[0]).join('\n');
  for (const [key, { ns }] of acs) {
    for (const n of ns) {
      const deferredHere = new RegExp(multi ? `SPEC-0*${key.slice(5)}/AC-${n}\\b` : `(^|[^\\w/-])AC-${n}\\b`, 'i').test(deferred);
      if (!covered.has(`${key}/AC-${n}`) && !deferredHere) {
        p.push(`${multi ? `${key}/` : ''}AC-${n} is covered by no step; cover it or list it on a "Deferred: AC-${n} — <reason>" line.`);
      }
    }
  }
  return p;
}

function main() {
  let input = {};
  try {
    input = JSON.parse(readFileSync(0, 'utf8') || '{}');
  } catch {
    process.exit(0); // never trap the agent on a hook bug
  }
  const transcript = readTranscript(input);
  if (afterHandback(input, transcript)) process.exit(0); // checked at hand-back; the agent cannot continue now
  const report = hookReport(input, transcript);
  if (!report || EARLY_EXIT.test(report.slice(0, 400))) process.exit(0);

  const projectDir = process.env.CLAUDE_PROJECT_DIR || input.cwd || process.cwd();
  const loadSpec = specLoader(projectDir);
  let problems;
  try {
    problems = checkPlanReport(report, loadSpec);
  } catch {
    process.exit(0); // never trap the agent on a hook bug
  }
  const file = stateFile(input, 'implementation-planner');
  let blocks = readBlocks(input, file);
  if (!problems.length || blocks >= MAX_BLOCKS) {
    writeBlocks(file, 0);
    process.exit(0);
  }
  blocks += 1;
  writeBlocks(file, blocks);
  process.stderr.write(
    `Plan check ${blocks}/${MAX_BLOCKS} failed (implementation-planner):\n` + problems.map((p) => `- ${p}`).join('\n') +
      '\n\nFix the plan to match the Output format and finish again. Never add spec text or ask what to build: a spec problem goes back to spec-creator via "## Spec needed".\n',
  );
  process.exit(2);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) main();
