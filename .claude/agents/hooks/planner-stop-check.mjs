#!/usr/bin/env node
// Plan check for the `implementation-planner` subagent. Wired twice: PreToolUse SubagentHandback (blocks delivery,
// so the agent can still fix the plan) and Stop (plain-text endings). After a delivered hand-back it does nothing
// (lib/hook-input.mjs). Checks the shape of the plan, not its judgement:
//   - a "Requirements check" section exists
//   - a "Questions for the user" section exists and its first question is the execution mode: it offers both
//     single-agent and multi-agent and marks one option "(Recommended)"
// A "Clarification needed" answer is exempt. Fails open when the report is missing, and stops blocking after
// MAX_BLOCKS (lib/stop-state.mjs).
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { readTranscript, hookReport, afterHandback } from './lib/hook-input.mjs';
import { MAX_BLOCKS, stateFile, readBlocks, writeBlocks } from './lib/stop-state.mjs';
import { section } from './reviewer-stop-check.mjs';

const EARLY_EXIT = /Clarification needed/i;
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

/** @returns {string[]} problems */
export function checkPlanReport(report) {
  const problems = [];
  if (!hasSection(report, 'Requirements check')) {
    problems.push('Missing "### Requirements check" (write "No issues found" when there are none).');
  }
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

  const problems = checkPlanReport(report);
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
      '\n\nFix the plan to match the Output format and finish again. Do not add spec text to fill gaps; ask instead.\n',
  );
  process.exit(2);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) main();
