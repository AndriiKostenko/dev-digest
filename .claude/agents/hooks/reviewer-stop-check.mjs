#!/usr/bin/env node
// Report check for the read-only reviewers: `--agent architecture-reviewer|correctness-reviewer|plan-verifier`. Wired twice:
// PreToolUse SubagentHandback (blocks delivery, so the agent can still fix the report) and Stop (plain-text
// endings). After a delivered hand-back it does nothing (lib/hook-input.mjs).
// Checks the shape of the final report, not its judgement:
//   architecture-reviewer  if server/src changed, lint:arch or depcruise was actually run; every finding cites
//                          path:line in its Location or Evidence column
//   plan-verifier          every plan step **S<n>** from the brief has a matrix row; verdicts use the fixed
//                          vocabulary; every `Met` row carries evidence (path:line or a backticked command) in its
//                          Evidence column, so a backticked word in the Requirement column does not count;
//                          every AC of the plan's spec has its own row (`AC-n`, or `SPEC-NN/AC-n` with several
//                          specs), and an AC whose `[Verify: …]` includes unit or integration is `Met` only by
//                          the Test method
//   plan-verifier, gap mode the brief says `Mode: gap` (the early pass after implementation): the report is a
//                          "Plan Gap Report" with one row per step and AC, verdicts Implemented | Missing |
//                          Contradicts | Not verifiable, and every `Implemented` cites path:line; a final run
//                          (no `Mode: gap`) may not return a gap report
//   correctness-reviewer   every finding cites path:line, states a concrete failure scenario and uses the
//                          severity scale; the verdict is not PASS while a CRITICAL or WARNING finding remains
// Fails open when the report or transcript is missing, and stops blocking after MAX_BLOCKS (lib/stop-state.mjs).
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { firstUserText, toolUses } from './lib/transcript.mjs';
import { readTranscript, hookReport, afterHandback } from './lib/hook-input.mjs';
import { MAX_BLOCKS, stateFile, readBlocks, writeBlocks } from './lib/stop-state.mjs';
import { parsePorcelain } from './implementer-stop-check.mjs';
import { planSpecs, specCriteria, specKey, specLoader } from './lib/spec.mjs';

export const VERDICTS = ['Met', 'Partially met', 'Not met', 'Not verifiable', 'Needs runtime'];
export const GAP_VERDICTS = ['Implemented', 'Missing', 'Contradicts', 'Not verifiable'];
export const SEVERITIES = ['CRITICAL', 'WARNING', 'SUGGESTION'];
const GAP_BRIEF = /^[\s>*_-]*Mode\**:\**\s*gap\b/im;
const GAP_REPORT = /^#{1,3}\s*Plan Gap Report\b/im;
const LOC = /[\w./@[\]()-]+\.[A-Za-z]{1,5}:\d+/;
const BACKTICKED = /`[^`]+`/;
const EARLY_EXIT = /Clarification needed|Nothing to review|Nothing implemented/i;

const norm = (s) => String(s).replace(/[*`]/g, '').trim();

/** Cells of a markdown table row. An escaped `\|` (e.g. a piped command in backticks) stays inside its cell. */
export function cells(row) {
  return row.trim().replace(/^\|/, '').replace(/(?<!\\)\|$/, '').split(/(?<!\\)\|/).map((c) => c.trim());
}

const SEPARATOR = /^\s*\|\s*:?-{3,}/;

/** Every markdown table in `text`: normalised header cells ([] when there is no header) and its data rows. */
export function tables(text) {
  const lines = String(text ?? '').split('\n');
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    if (!/^\s*\|/.test(lines[i])) continue;
    const table = { header: [], rows: [] };
    if (SEPARATOR.test(lines[i + 1] ?? '')) {
      table.header = cells(lines[i]).map(norm);
      i += 2;
    }
    for (; i < lines.length && /^\s*\|/.test(lines[i]); i++) if (!SEPARATOR.test(lines[i])) table.rows.push(lines[i]);
    out.push(table);
  }
  return out;
}

/**
 * Text of the row's cells under headers matching `re`, so a backticked word in another column (e.g. Requirement)
 * cannot pass as evidence. Without a matching header: `fallback(row)`.
 */
export function columnText(header, row, re, fallback) {
  const idx = header.flatMap((h, i) => (re.test(h) ? [i] : []));
  if (!idx.length) return fallback(row);
  const c = cells(row);
  return idx.map((i) => c[i] ?? '').join(' | ');
}

/** Data rows of every markdown table in `text` (header and separator rows dropped). */
export function tableRows(text) {
  const lines = String(text ?? '').split('\n');
  const rows = [];
  for (let i = 0; i < lines.length; i++) {
    if (!/^\s*\|/.test(lines[i])) continue;
    if (/^\s*\|\s*:?-{3,}/.test(lines[i])) continue;
    if (/^\s*\|\s*:?-{3,}/.test(lines[i + 1] ?? '')) continue; // header row
    rows.push(lines[i]);
  }
  return rows;
}

/** Text of a `### <heading>` section, up to the next ## or ### heading. */
export function section(text, heading) {
  const lines = String(text ?? '').split('\n');
  const start = lines.findIndex((l) => new RegExp(`^#{2,3}\\s+${heading}\\b`, 'i').test(l));
  if (start < 0) return '';
  const out = [];
  for (let i = start + 1; i < lines.length && !/^#{2,3}\s/.test(lines[i]); i++) out.push(lines[i]);
  return out.join('\n');
}

/** @returns {string[]} problems */
export function checkArchReport(report, { serverChanged, ranLint }) {
  const problems = [];
  if (serverChanged && ranLint === false) {
    problems.push('server/src changed, but neither `cd server && pnpm lint:arch` nor depcruise was run. Run it and report it under "Deterministic checks".');
  }
  for (const { header, rows } of tables(section(report, 'Findings'))) {
    for (const row of rows) {
      const c = cells(row);
      if (c.every((x) => /^(none|—|-|)$/i.test(norm(x)))) continue;
      const evidence = columnText(header, row, /^(location|evidence)$/i, (r) => r);
      if (!LOC.test(evidence)) problems.push(`Finding ${norm(c[0]) || '(no id)'} has no path:line in its Location or Evidence column.`);
    }
  }
  return problems;
}

export function stepIds(brief) {
  return [...new Set([...String(brief ?? '').matchAll(/\*\*S(\d+)\b/g)].map((m) => `S${m[1]}`))];
}

/** @returns {string[]} problems */
const ROW_ID = /^(?:[STRO]\d+|(?:SPEC-\d+\/)?AC-\d+)\b/i;

/**
 * The spec ACs the plan in `brief` must be verified against: Map "AC-3" (one spec) or "SPEC-7/AC-3" → Verify kinds.
 * @param loadSpec (rel) => spec text, or null
 */
export function briefCriteria(brief, loadSpec) {
  const out = new Map();
  const { paths } = planSpecs(brief);
  for (const rel of paths) {
    const md = loadSpec(rel);
    if (md === null) continue;
    for (const c of specCriteria(md)) out.set(paths.length > 1 ? `${specKey(rel.match(/SPEC-(\d+)/i)?.[1] ?? 0)}/AC-${c.n}` : `AC-${c.n}`, c.kinds);
  }
  // ACs the plan defers are verified as not done (an O row), not as ACs.
  const deferred = [...String(brief ?? '').matchAll(/^.*\bDeferred:(.*)$/gim)].map((m) => m[1]).join(' ');
  for (const r of deferred.matchAll(/(?:SPEC-(\d+)\/)?AC-(\d+)/gi)) out.delete(r[1] ? `${specKey(r[1])}/AC-${Number(r[2])}` : `AC-${Number(r[2])}`);
  return out;
}

/** Normalised row id: `S2`, `AC-3`, `SPEC-7/AC-3`. */
const rowKey = (id) => {
  const m = id.match(/^(?:SPEC-(\d+)\/)?AC-(\d+)/i);
  if (!m) return id.match(/^[STRO]\d+/i)[0].toUpperCase();
  return m[1] ? `${specKey(m[1])}/AC-${Number(m[2])}` : `AC-${Number(m[2])}`;
};

export const isGapBrief = (brief) => GAP_BRIEF.test(String(brief ?? ''));

export function checkVerifierReport(report, brief, loadSpec = () => null) {
  const gapReport = GAP_REPORT.test(String(report ?? ''));
  if (isGapBrief(brief)) {
    if (!gapReport) return ['The brief says "Mode: gap": return a "## Plan Gap Report" (Inspection only, no checks run), not the final Plan Verification Report.'];
    return checkGapReport(report, brief, loadSpec);
  }
  if (gapReport) return ['This is the final verification (the brief has no "Mode: gap"): return the full "## Plan Verification Report", not a gap report.'];
  return checkFinalReport(report, brief, loadSpec);
}

/** Matrix rows (any table) whose first cell is an item id, with their table header. */
function matrixRows(report) {
  return tables(report).flatMap(({ header, rows: rs }) => rs.filter((r) => ROW_ID.test(norm(cells(r)[0]))).map((row) => ({ header, row })));
}

/** Rows for every plan step and every (non-deferred) spec AC. */
function coverageProblems(rows, brief, criteria) {
  const problems = [];
  const ids = new Set(rows.map(({ row }) => rowKey(norm(cells(row)[0]))));
  const missing = stepIds(brief).filter((s) => !ids.has(s));
  if (missing.length) problems.push(`No matrix row for plan step(s): ${missing.join(', ')}.`);
  const missingAc = [...criteria.keys()].filter((k) => !ids.has(k));
  if (missingAc.length) problems.push(`No matrix row for spec criteria: ${missingAc.join(', ')} (one row per AC, ID as in the spec).`);
  return problems;
}

export function checkGapReport(report, brief, loadSpec = () => null) {
  const rows = matrixRows(report);
  const problems = coverageProblems(rows, brief, briefCriteria(brief, loadSpec));
  const vocab = new Map(GAP_VERDICTS.map((v) => [v.toLowerCase(), v]));
  for (const { header, row } of rows) {
    const c = cells(row);
    const id = norm(c[0]);
    const verdict = c.map((x) => vocab.get(norm(x).toLowerCase())).find(Boolean);
    if (!verdict) {
      problems.push(`${id}: gap verdict must be one of ${GAP_VERDICTS.join(' | ')}.`);
      continue;
    }
    const evidence = columnText(header, row, /^evidence$/i, (r) => cells(r).at(-1) ?? '');
    if (verdict === 'Implemented' && !LOC.test(evidence)) problems.push(`${id}: "Implemented" needs the path:line where it is implemented in the Evidence column.`);
  }
  return problems;
}

/** @returns {string[]} problems */
export function checkCorrectnessReport(report) {
  const problems = [];
  let blocking = 0;
  for (const { header, rows } of tables(section(report, 'Findings'))) {
    for (const row of rows) {
      const c = cells(row);
      if (c.every((x) => /^(none|—|-|)$/i.test(norm(x)))) continue;
      const id = norm(c[0]) || '(no id)';
      const evidence = columnText(header, row, /^(location|evidence)$/i, (r) => r);
      if (!LOC.test(evidence)) problems.push(`Finding ${id} has no path:line in its Location or Evidence column.`);
      const scenario = norm(columnText(header, row, /^failure scenario$/i, () => ''));
      if (!scenario || /^(—|-|n\/a|none)$/i.test(scenario)) problems.push(`Finding ${id} needs a concrete "Failure scenario" (input or state → wrong result); without one, drop it.`);
      const sev = c.map((x) => norm(x).toUpperCase()).find((x) => SEVERITIES.includes(x));
      if (!sev) problems.push(`Finding ${id}: severity must be one of ${SEVERITIES.join(' | ')}.`);
      if (sev === 'CRITICAL' || sev === 'WARNING') blocking++;
    }
  }
  const verdict = String(report).match(/\*\*Verdict:\*\*\s*([A-Z ]+?)(?:\s*·|\s*$)/m)?.[1]?.trim();
  if (!verdict) problems.push('Missing "**Verdict:** PASS | CHANGES REQUESTED".');
  else if (verdict === 'PASS' && blocking) problems.push(`Verdict is PASS, but ${blocking} CRITICAL/WARNING finding(s) remain: use CHANGES REQUESTED.`);
  return problems;
}

function checkFinalReport(report, brief, loadSpec) {
  const problems = [];
  const rows = matrixRows(report);
  const criteria = briefCriteria(brief, loadSpec);
  problems.push(...coverageProblems(rows, brief, criteria));
  const vocab = new Map(VERDICTS.map((v) => [v.toLowerCase(), v]));
  for (const { header, row } of rows) {
    const c = cells(row);
    const id = norm(c[0]);
    const verdict = c.map((x) => vocab.get(norm(x).toLowerCase())).find(Boolean);
    if (!verdict) {
      problems.push(`${id}: verdict must be one of ${VERDICTS.join(' | ')}.`);
      continue;
    }
    // Evidence column only; without an Evidence header, the last cell (the report format puts Evidence last).
    const evidence = columnText(header, row, /^evidence$/i, (r) => cells(r).at(-1) ?? '');
    if (verdict === 'Met' && !LOC.test(evidence) && !BACKTICKED.test(evidence)) {
      problems.push(`${id}: "Met" without evidence in the Evidence column (path:line or a backticked command).`);
    }
    const kinds = criteria.get(rowKey(id)) ?? [];
    if (verdict === 'Met' && kinds.some((k) => k === 'unit' || k === 'integration')) {
      const method = columnText(header, row, /^method$/i, (r) => cells(r)[3] ?? '');
      if (!/\btest\b/i.test(method)) problems.push(`${id}: the spec says [Verify: ${kinds.join(', ')}], so "Met" needs the Test method with the test's path:line and the command you ran; otherwise "Partially met" or "Not met".`);
    }
  }
  return problems;
}

function changedPaths(cwd) {
  const paths = new Set();
  try {
    execFileSync('git', ['diff', '--name-only', 'origin/main...HEAD'], { cwd, encoding: 'utf8' }).split('\n').filter(Boolean).forEach((p) => paths.add(p));
  } catch {
    /* no origin/main: working tree only */
  }
  try {
    parsePorcelain(execFileSync('git', ['status', '--porcelain=v1', '-z', '--untracked-files=all'], { cwd, encoding: 'utf8' })).forEach((p) => paths.add(p));
  } catch {
    /* not a git checkout */
  }
  return [...paths];
}

export function agentFromArgv(argv) {
  const i = argv.indexOf('--agent');
  return i >= 0 ? argv[i + 1] : undefined;
}

function main() {
  const agent = agentFromArgv(process.argv);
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
  let problems = [];
  if (agent === 'architecture-reviewer') {
    const serverChanged = changedPaths(projectDir).some((p) => p.startsWith('server/src/'));
    const ranLint = transcript ? toolUses(transcript).some((t) => t.name === 'Bash' && /lint:arch|depcruise/.test(String(t.input?.command ?? ''))) : undefined;
    problems = checkArchReport(report, { serverChanged, ranLint });
  } else if (agent === 'correctness-reviewer') {
    problems = checkCorrectnessReport(report);
  } else if (agent === 'plan-verifier') {
    problems = checkVerifierReport(report, firstUserText(transcript), specLoader(projectDir));
  } else {
    process.exit(0);
  }

  const file = stateFile(input, agent);
  let blocks = readBlocks(input, file);
  if (!problems.length || blocks >= MAX_BLOCKS) {
    writeBlocks(file, 0);
    process.exit(0);
  }
  blocks += 1;
  writeBlocks(file, blocks);
  process.stderr.write(
    `Report check ${blocks}/${MAX_BLOCKS} failed (${agent}):\n` + problems.map((p) => `- ${p}`).join('\n') +
      '\n\nFix the report and finish again. Never invent evidence: if you cannot cite a path:line or a command you ran, ' +
      'use "Not verifiable" (plan-verifier) or drop the finding (reviewers).\n',
  );
  process.exit(2);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) main();
