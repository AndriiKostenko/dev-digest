#!/usr/bin/env node
// Spec format check for the `spec-creator` subagent. Wired on PreToolUse SubagentHandback (blocks the report's
// delivery, so the agent fixes the spec) and on Stop (plain-text endings; a no-op after a delivered hand-back).
//
// It checks every SPEC-NN-<slug>.md this run wrote (<module>/specs/ or docs/specs/) that is not approved or
// implemented (those belong to the user), and the report itself:
//   - title `# Spec: <name>`, `Spec ID: SPEC-NN` equal to the file's number and unique in the repo,
//     `Status: draft`, a `Supersedes:` line whose paths exist (or "none");
//   - every section of the template, non-empty and in order;
//   - each acceptance criterion is `- **AC-N** …`, numbered 1..n, in one EARS pattern, with `shall`,
//     without vague words, and ends with `[Verify: unit|integration|e2e|manual]` (one or more, comma-separated);
//   - when <specs folder>/designs/SPEC-NN/ exists, Design review names that folder;
//   - every `[NEEDS CLARIFICATION: Qn — …]` marker names a **Qn** listed in Open questions, every Open question
//     names its clarification category [C1]–[C6], and no "assumption" stands in for an answer;
//   - the number is free across the repo: this tree, the other git worktrees (their uncommitted drafts too) and
//     the tip of every local and remote-tracking branch, so parallel worktrees do not take the same SPEC-NN;
//   - the report has "Questions for the user" and names each checked spec. With no spec written, it must be
//     State CLARIFICATION NEEDED or State BLOCKING QUESTIONS with at least one question (dialog: blocking
//     questions first, before any draft; the rest go inline into the draft's Open questions).
// Stops blocking after MAX_BLOCKS (lib/stop-state.mjs) and fails open on its own errors.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { join, posix, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { MAX_BLOCKS, stateFile, readBlocks, writeBlocks } from './lib/stop-state.mjs';
import { parsePorcelain } from './implementer-stop-check.mjs';
import { SPEC_PATH, isSpecPath, specStatus } from './spec-creator-guard.mjs';
import { readTranscript, afterHandback, hookReport } from './lib/hook-input.mjs';
import { toolUses } from './lib/transcript.mjs';
import { toRepoPath } from './implementer-guard.mjs';

export const SECTIONS = [
  'Problem and user',
  'Goals / Non-goals',
  'User stories',
  'Acceptance criteria (EARS)',
  'Edge cases',
  'Design review',
  'Non-functional requirements',
  'Inputs and provenance',
  'Untrusted inputs',
  'Decisions',
  'Open questions',
];
const AC_SECTION = 'Acceptance criteria (EARS)';

// Words that make a criterion untestable. Matched as whole words outside inline code, case-insensitively.
export const VAGUE = [
  'fast', 'faster', 'quick', 'quickly', 'slow', 'properly', 'correctly', 'appropriate', 'appropriately',
  'user-friendly', 'intuitive', 'intuitively', 'easy', 'easily', 'simple', 'simply', 'robust', 'efficient',
  'efficiently', 'seamless', 'seamlessly', 'reasonable', 'reasonably', 'adequate', 'normal', 'normally', 'nice',
  'good', 'optimal', 'flexible', 'etc', 'should', 'as needed', 'if possible', 'as appropriate', 'and/or',
  'some', 'several', 'many', 'usually', 'generally',
];

/** `## Heading` → body text, in document order (fenced blocks are kept inside their section). */
export function sections(md) {
  const out = [];
  let fenced = false;
  for (const line of String(md).split('\n')) {
    if (/^\s*(```|~~~)/.test(line)) fenced = !fenced;
    const h = !fenced && line.match(/^##\s+(.+?)\s*$/);
    if (h) out.push({ title: h[1], body: [] });
    else if (out.length) out[out.length - 1].body.push(line);
  }
  return out.map((s) => ({ title: s.title, body: s.body.join('\n') }));
}

/** Acceptance criteria from the AC section body: `- **AC-N** text`, with indented continuation lines joined. */
export function parseCriteria(body) {
  const items = [];
  const stray = [];
  for (const line of String(body).split('\n')) {
    const m = line.match(/^\s*[-*]\s+\*\*AC-(\d+)\*\*\s*[:.—-]?\s*(.*)$/);
    if (m) items.push({ n: Number(m[1]), text: m[2].trim() });
    else if (/^\s*[-*]\s+/.test(line) && !/^\s{2,}/.test(line)) stray.push(line.trim());
    else if (items.length && /^\s+\S/.test(line)) items[items.length - 1].text += ` ${line.trim()}`;
  }
  return { items, stray };
}

// How each criterion is checked; test-writer and plan-verifier read it to pick the test level.
export const VERIFY_KINDS = ['unit', 'integration', 'e2e', 'manual'];
const VERIFY_TAG = /\s*\[Verify:\s*([^\]]*)\]\s*$/i;

/** Splits the trailing `[Verify: …]` tag off a criterion. `problem` is null when the tag is valid. */
export function splitVerify(text) {
  const m = String(text).match(VERIFY_TAG);
  if (!m) return { text: String(text), kinds: [], problem: `missing "[Verify: ${VERIFY_KINDS.join('|')}]" at the end` };
  const kinds = m[1].split(',').map((k) => k.trim().toLowerCase()).filter(Boolean);
  const bad = kinds.filter((k) => !VERIFY_KINDS.includes(k));
  let problem = null;
  if (!kinds.length) problem = `empty Verify tag; use ${VERIFY_KINDS.join(', ')}`;
  else if (bad.length) problem = `unknown Verify kind (${bad.join(', ')}); use ${VERIFY_KINDS.join(', ')}`;
  return { text: String(text).slice(0, m.index), kinds, problem };
}

// A gap the spec-creator may not guess: `[NEEDS CLARIFICATION: Q3 — file limit]`. Inline code is ignored (examples).
const MARKER = /\[NEEDS CLARIFICATION\b([^\]]*)\]/gi;
export const CATEGORIES = ['C1', 'C2', 'C3', 'C4', 'C5', 'C6'];

/** `[NEEDS CLARIFICATION …]` markers outside inline code; `q` is the question id they name, or null. */
export function clarificationMarkers(md) {
  return [...stripCode(md).matchAll(MARKER)].map((m) => ({ raw: m[0], q: m[1].match(/^\s*:\s*(Q\d+)\b/i)?.[1]?.toUpperCase() ?? null }));
}

const stripMarkers = (s) => String(s).replace(MARKER, '…');

const stripCode = (s) => String(s).replace(/`[^`]*`/g, '`…`');

/** null when the text is a valid EARS criterion, else the reason. */
export function earsProblem(text) {
  const t = stripCode(text).trim();
  if (!/\bshall\b/.test(t)) return 'no "shall"';
  if (/^The\s.+?\sshall\b/.test(t)) return null; // ubiquitous
  // Complex EARS: an optional WHILE/WHERE precondition, then a trigger, then "the <system> shall".
  const m = t.match(/^(?:(?:WHILE|WHERE)\s[^,]+,\s+)?(WHEN|WHILE|WHERE|IF)\s.+?,\s+(THEN\s+)?the\s.+?\sshall\b/);
  if (!m) {
    return 'not an EARS pattern: start with "The <system> shall", "WHEN …, the <system> shall", "WHILE …", ' +
      '"IF …, THEN the <system> shall" or "WHERE …" (keywords in capitals)';
  }
  if (m[1] === 'IF' && !m[2]) return 'IF needs ", THEN the <system> shall"';
  if (m[1] !== 'IF' && m[2]) return `THEN belongs only to IF (unwanted behaviour), not to ${m[1]}`;
  return null;
}

export function vagueWords(text) {
  const t = stripCode(text).toLowerCase();
  return VAGUE.filter((w) => new RegExp(`(^|[^\\w-])${w.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')}(?=$|[^\\w-])`).test(t));
}

/**
 * @param rel repo-relative spec path
 * @param ctx {{ exists(rel): boolean, otherIds(num): string[] }}
 * @returns {string[]} problems
 */
export function checkSpec(md, rel, { exists, otherIds }) {
  const p = [];
  const num = rel.match(SPEC_PATH)?.[2];
  const lines = String(md).split('\n');
  if (!/^#\s+Spec:\s+\S/.test(lines.find((l) => /^#\s/.test(l)) ?? '')) p.push('first heading must be "# Spec: <feature name>"');
  const id = String(md).match(/^Spec ID:[ \t]*(\S*)/m)?.[1];
  if (!id) p.push('missing "Spec ID: SPEC-NN" line');
  else if (id !== `SPEC-${num}`) p.push(`Spec ID is "${id}" but the file name says SPEC-${num}`);
  const dup = otherIds(num);
  if (dup.length) p.push(`SPEC-${num} is already used by ${dup.join(', ')}; take the next free number`);
  const status = specStatus(md);
  if (status !== 'draft') p.push(`Status must be "draft" (found "${status ?? 'none'}")`);
  const sup = String(md).match(/^Supersedes:[ \t]*(.*)$/m);
  if (!sup) p.push('missing "Supersedes:" line (write "Supersedes: none" when nothing is replaced)');
  else {
    const value = sup[1].trim();
    const paths = [...value.matchAll(/(?:\]\(|`|^|\s)((?:\.{0,2}\/)?[\w.-]+(?:\/[\w.-]+)*\.md)/g)].map((m) => m[1]);
    if (!paths.length && !/^(none|—|-|n\/a)$/i.test(value)) p.push(`Supersedes "${value}" names no spec file; use a path or "none"`);
    for (const sp of paths) {
      const fromRoot = sp.replace(/^\.?\//, '');
      const fromDir = posix.normalize(posix.join(posix.dirname(rel), sp));
      if (!exists(fromRoot) && !exists(fromDir)) p.push(`Supersedes points to ${sp}, which does not exist`);
    }
  }

  const found = sections(md);
  const titles = found.map((s) => s.title);
  const missing = SECTIONS.filter((s) => !titles.includes(s));
  if (missing.length) p.push(`missing sections: ${missing.map((s) => `"## ${s}"`).join(', ')}`);
  const order = titles.filter((t) => SECTIONS.includes(t));
  if (!missing.length && order.join('|') !== SECTIONS.join('|')) p.push(`sections out of order; expected: ${SECTIONS.join(' → ')}`);
  for (const s of found) {
    if (SECTIONS.includes(s.title) && !s.body.replace(/<!--[\s\S]*?-->/g, '').trim()) p.push(`section "## ${s.title}" is empty (write "None." if that is the answer)`);
  }

  const ac = found.find((s) => s.title === AC_SECTION);
  if (ac) {
    const { items, stray } = parseCriteria(ac.body);
    if (!items.length) p.push('no acceptance criteria; write them as "- **AC-1** WHEN …, the <system> shall …"');
    for (const s of stray) p.push(`bullet in acceptance criteria without an AC id: "${s.slice(0, 80)}"`);
    items.forEach((it, i) => {
      if (it.n !== i + 1) p.push(`AC-${it.n}: expected AC-${i + 1} (number them 1..n without gaps or repeats)`);
      const verify = splitVerify(it.text);
      if (verify.problem) p.push(`AC-${it.n}: ${verify.problem}`);
      const ears = earsProblem(stripMarkers(verify.text));
      if (ears) p.push(`AC-${it.n}: ${ears}`);
      const vague = vagueWords(stripMarkers(verify.text));
      if (vague.length) p.push(`AC-${it.n}: vague wording (${vague.join(', ')}); state a measurable condition`);
    });
  }

  const open = found.find((s) => s.title === 'Open questions');
  const questions = new Map();
  for (const line of String(open?.body ?? '').split('\n')) {
    const m = line.match(/^\s*[-*]\s+\*\*(Q\d+)\*\*/i);
    if (m) questions.set(m[1].toUpperCase(), line);
  }
  for (const [q, line] of questions) {
    if (!/\[C[1-6]\]/.test(line)) p.push(`Open question ${q}: name its clarification category, e.g. "- **${q}** [C5] …"`);
  }
  if (/\bassum(e|ed|es|ing|ption|ptions)\b/i.test(stripCode(open?.body ?? ''))) {
    p.push('Open questions: no assumptions; mark the gap with [NEEDS CLARIFICATION: Qn — …] where the answer belongs');
  }
  for (const m of clarificationMarkers(md)) {
    if (!m.q) p.push(`marker "${m.raw.slice(0, 60)}" must name its question: [NEEDS CLARIFICATION: Qn — …]`);
    else if (!questions.has(m.q)) p.push(`marker "${m.raw.slice(0, 60)}" names ${m.q}, which is not in Open questions`);
  }

  const designDir = `${rel.match(SPEC_PATH)[1]}/designs/SPEC-${num}`;
  const review = found.find((s) => s.title === 'Design review');
  if (exists(designDir) && review && !review.body.includes(`designs/SPEC-${num}`)) {
    p.push(`${designDir}/ exists; Design review must name the design files it analysed`);
  }
  return p;
}

/** Problems with the hand-back report itself. */
export function checkReport(report, specPaths) {
  const r = String(report ?? '');
  const clarification = /\*\*State:\*\*\s*CLARIFICATION NEEDED/i.test(r) || /^\s*(#{1,4}\s+)?Clarification needed\b/i.test(r);
  if (clarification && !specPaths.length) return [];
  const p = [];
  if (clarification) p.push('CLARIFICATION NEEDED is for a request with no feature to spec; this run wrote a draft, so return DRAFT READY or BLOCKING QUESTIONS');
  if (!/^#{2,3}\s+Spec Report\b/m.test(r)) p.push('report must start with "## Spec Report — <feature>"');
  for (const sp of specPaths) if (!r.includes(sp)) p.push(`report does not name ${sp}`);
  const q = r.match(/^#{3,4}\s+Questions for the user\b[^\n]*\n([\s\S]*?)(?=^#{2,4}\s|(?![\s\S]))/m);
  if (!q) p.push('report needs a "### Questions for the user" section (write "None." when there are none)');
  if (!specPaths.length) {
    const blocking = /\*\*State:\*\*\s*BLOCKING QUESTIONS/i.test(r);
    const asked = q && /\*\*Q\d+\b/.test(q[1]);
    if (!blocking || !asked) {
      p.push('no spec draft was written: either write the draft (non-blocking questions go into its Open questions), ' +
        'or return "**State:** BLOCKING QUESTIONS" with the blocking **Q** blocks, or "**State:** CLARIFICATION NEEDED"');
    }
  }
  return p;
}

const gitLines = (cwd, args) =>
  execFileSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }).split('\n').filter(Boolean);
const treeSpecs = (cwd) => gitLines(cwd, ['ls-files', '--cached', '--others', '--exclude-standard']).filter(isSpecPath);
const SPEC_DIRS = ['server', 'client', 'reviewer-core', 'e2e', 'mcp', 'docs'].map((m) => `${m}/specs`);

/** Spec files in the other worktrees and at every branch tip: path → where it was seen. Best effort. */
export function specsElsewhere(projectDir) {
  const out = new Map();
  // A spec that HEAD has but the working tree no longer does was renamed or removed here: not a clash.
  let head = new Set();
  try { head = new Set(gitLines(projectDir, ['ls-tree', '-r', '--name-only', 'HEAD', '--', ...SPEC_DIRS])); } catch { /* no commits yet */ }
  const gone = (f) => head.has(f) && !existsSync(join(projectDir, f));
  const add = (f, where) => { if (isSpecPath(f) && !gone(f) && !out.has(f)) out.set(f, where); };
  try {
    const real = (d) => { try { return realpathSync(d); } catch { return resolve(d); } };
    const here = real(projectDir);
    const trees = gitLines(projectDir, ['worktree', 'list', '--porcelain']).filter((l) => l.startsWith('worktree ')).map((l) => l.slice(9));
    for (const wt of trees) {
      if (!existsSync(wt) || real(wt) === here) continue;
      try { for (const f of treeSpecs(wt)) add(f, `worktree ${wt}`); } catch { /* a broken worktree is skipped */ }
    }
  } catch { /* no worktrees */ }
  try {
    for (const ref of gitLines(projectDir, ['for-each-ref', '--format=%(refname:short)', 'refs/heads', 'refs/remotes'])) {
      if (ref.endsWith('/HEAD')) continue;
      try {
        for (const f of gitLines(projectDir, ['ls-tree', '-r', '--name-only', ref, '--', ...SPEC_DIRS])) add(f, `branch ${ref}`);
      } catch { /* unreadable ref */ }
    }
  } catch { /* no commits yet */ }
  return out;
}

export function repoContext(projectDir) {
  const specs = treeSpecs(projectDir);
  const elsewhere = specsElsewhere(projectDir);
  const sameNum = (f, num) => Number(f.match(SPEC_PATH)[2]) === Number(num);
  return {
    exists: (rel) => existsSync(join(projectDir, rel)),
    otherIds: (num, self) => [
      ...specs.filter((f) => f !== self && sameNum(f, num)),
      ...[...elsewhere].filter(([f]) => f !== self && !specs.includes(f) && sameNum(f, num)).map(([f, where]) => `${f} (${where})`),
    ],
  };
}

/** Spec paths this agent wrote or edited, from its transcript; null when the transcript is unavailable. */
export function writtenSpecs(transcript, projectDir) {
  const uses = toolUses(transcript);
  if (!uses.length) return null;
  const out = new Set();
  for (const u of uses) {
    if (!['Write', 'Edit', 'MultiEdit'].includes(u.name)) continue;
    const rel = toRepoPath(u.input?.file_path, projectDir);
    if (isSpecPath(rel)) out.add(rel);
  }
  return out;
}

function main() {
  let input = {};
  try {
    input = JSON.parse(readFileSync(0, 'utf8') || '{}');
  } catch {
    process.exit(0);
  }
  const transcript = readTranscript(input);
  if (afterHandback(input, transcript)) process.exit(0); // checked at hand-back; the agent cannot continue now
  const projectDir = process.env.CLAUDE_PROJECT_DIR || input.cwd || process.cwd();
  const file = stateFile(input, 'spec-creator');
  let blocks = readBlocks(input, file);
  const problems = {};
  let checked = [];
  try {
    const status = execFileSync('git', ['status', '--porcelain=v1', '-z', '--untracked-files=all'], { cwd: projectDir, encoding: 'utf8' });
    const ctx = repoContext(projectDir);
    // Only this run's drafts: another uncommitted draft in the tree is not the agent's to fix or report.
    const mine = writtenSpecs(transcript, projectDir);
    for (const rel of parsePorcelain(status).filter((f) => isSpecPath(f) && (!mine || mine.has(f)))) {
      const md = readFileSync(join(projectDir, rel), 'utf8');
      if (['approved', 'implemented'].includes(specStatus(md))) continue; // the user's, not the agent's
      checked.push(rel);
      const bad = checkSpec(md, rel, { exists: ctx.exists, otherIds: (num) => ctx.otherIds(num, rel) });
      if (bad.length) problems[rel] = bad;
    }
    const rp = checkReport(hookReport(input, transcript), checked);
    if (rp.length) problems['(report)'] = rp;
  } catch {
    process.exit(0); // never trap the agent on a hook error
  }
  if (!Object.keys(problems).length || blocks >= MAX_BLOCKS) {
    writeBlocks(file, 0);
    process.exit(0);
  }
  blocks += 1;
  writeBlocks(file, blocks);
  process.stderr.write(
    `Spec check ${blocks}/${MAX_BLOCKS} failed. Fix the spec or the report, then hand back again.\n` +
      Object.entries(problems).map(([rel, bad]) => `${rel}\n` + bad.map((b) => `  - ${b}`).join('\n')).join('\n') +
      '\n',
  );
  process.exit(2);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) main();
