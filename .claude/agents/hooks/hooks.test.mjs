// Run: node --test .claude/agents/hooks/hooks.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkCommand, shellExpansion, uniqOperands } from './planner-readonly-bash.mjs';
import { checkBash, checkFile, check, checkGrep, toRepoPath, WRITE_OPS } from './implementer-guard.mjs';
import { parsePorcelain, packagesToCheck, preloadedSkills, loadedSkills, missingSkills } from './implementer-stop-check.mjs';
import { checkReviewerCommand, profileFromArgv } from './reviewer-readonly-bash.mjs';
import { checkArchReport, checkVerifierReport, checkCorrectnessReport, isGapBrief, stepIds, tableRows, section, cells } from './reviewer-stop-check.mjs';
import { touchedPaths, scopePaths } from './implementer-stop-check.mjs';
import { parseArgs as verifyArgs, toPackagePath, testCommand, testCheck, vitestSummary, testFailureExcerpt, typecheckExcerpt } from '../scripts/verify.mjs';
import { treeKey, openCache, getPass, putPass, cacheKey, TTL_MS } from '../../skills/pr-self-review/scripts/lib/check-cache.mjs';
import { toolUses, firstUserText, finalReport } from './lib/transcript.mjs';
import { checkTestWriterBash, checkTestWriterFile } from './test-writer-guard.mjs';
import { PROFILES, testFilesByPackage, agentFromArgv } from './implementer-stop-check.mjs';
import { takeSnapshot, restoreSnapshots, clearSnapshots, snapshotDir } from './lib/snapshots.mjs';
import { isDocPath, checkDocWriterFile } from './doc-writer-guard.mjs';
import { classifySpan, extractClaims, addedLines, unresolved, pathResolves } from './doc-writer-stop-check.mjs';
import { agentTranscriptPath, hookReport, afterHandback, isHandback } from './lib/hook-input.mjs';
import { checkPlanReport, firstQuestion, planSteps, checkAnchors, checkBatches } from './planner-stop-check.mjs';
import { isSpecPath, specStatus, checkSpecCreatorFile, applyEdits } from './spec-creator-guard.mjs';
import { sections, parseCriteria, earsProblem, vagueWords, checkSpec, checkReport, writtenSpecs, SECTIONS, splitVerify, repoContext, clarificationMarkers } from './spec-creator-stop-check.mjs';
import { planSpecs, specCriteria } from './lib/spec.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..', '..', '..');
const routing = JSON.parse(readFileSync(join(ROOT, '.claude/skills/pr-self-review/routing.json'), 'utf8'));

// ── planner-readonly-bash ───────────────────────────────────────────────────
test('planner: read-only commands pass', () => {
  for (const cmd of [
    'git log -S rollupSeverities --oneline',
    'git show e07efea --stat',
    'git -C server log --oneline -- src/modules/pulls | head -20',
    'git diff origin/main...HEAD --name-only',
    'git branch --show-current',
    'diff server/src/vendor/shared/contracts/trace.ts client/src/vendor/shared/contracts/trace.ts',
    'ls server/src/modules && cat server/package.json | jq .scripts',
    "grep -rn 'AgentStats' server/src 2>/dev/null",
    'git log --oneline 2>&1 | head -5',
    'find client/src -name "*.test.tsx" -not -path "*/node_modules/*"',
    'gh pr view 11',
    'cd server && git status',
  ]) assert.equal(checkCommand(cmd), null, cmd);
});

test('planner: writing or unknown commands are blocked', () => {
  for (const cmd of [
    'git commit -m x',
    'git checkout main',
    'git branch new-feature',
    'git -c core.pager=sh log',
    'git diff --output=/tmp/x',
    'echo hi > notes.md',
    'cat a >> b',
    'ls $(rm -rf x)',
    'ls `whoami`',
    'rm -rf node_modules',
    'find . -name x -delete',
    'find . -exec rm {} ;',
    'sed -i s/a/b/ file',
    'pnpm install',
    'node -e "1"',
    'sort -o out.txt in.txt',
    'sleep 5 &',
    'gh pr create',
    'FOO=1 ls',
    'tee out.txt',
  ]) assert.notEqual(checkCommand(cmd), null, cmd);
});

// ── implementer-guard ───────────────────────────────────────────────────────
const P = '/repo';
test('implementer: normal build/test commands pass', () => {
  for (const cmd of [
    'cd server && pnpm typecheck && pnpm exec vitest run --exclude "**/*.it.test.ts"',
    'cd server && pnpm lint:arch',
    'cd server && pnpm db:generate',
    'cd client && pnpm test',
    'cd reviewer-core && npm test',
    'cd server && pnpm add zod-to-json-schema',
    'git status && git diff',
    'git add server/src/modules/agent-stats',
    'docker ps',
    'rm client/src/old.ts',
    'diff server/src/vendor/shared/contracts/a.ts client/src/vendor/shared/contracts/a.ts',
    'gh pr view',
  ]) assert.equal(checkBash(cmd, { cwd: P, projectDir: P }), null, cmd);
});

test('implementer: forbidden commands are blocked', () => {
  for (const cmd of [
    'git commit -m "feat: x"',
    'git "push" origin HEAD',
    'git -C server reset --hard',
    'git stash',
    'git checkout -- file.ts',
    'git branch -D old',
    'gh pr create --fill',
    'gh api repos/x/y/pulls -X POST',
    'docker compose down -v',
    'docker compose down',
    'docker volume rm devdigest_pgdata',
    'cd server && pnpm db:migrate',
    'pnpm run db:seed',
    'npx drizzle-kit push',
    'rm -rf client/.next',
    'pnpm add lodash',
    "echo 'x' > server/src/db/migrations/0009_x.sql",
    'sed -i s/a/b/ .claude/settings.json',
    'cat server/.env',
  ]) assert.notEqual(checkBash(cmd, { cwd: P, projectDir: P }), null, cmd);
});

test('implementer: install allowed when cwd is a package', () => {
  assert.equal(checkBash('pnpm add zod', { cwd: '/repo/server', projectDir: P }), null);
  assert.equal(checkBash('npm install zod', { cwd: '/repo/mcp', projectDir: P }), null, 'mcp is a package');
  assert.equal(checkBash('cd mcp && npm ci', { cwd: P, projectDir: P }), null, 'cd into mcp');
});

test('implementer: protected files', () => {
  const blocked = [
    'server/src/db/migrations/0010_x.sql',
    'server/src/db/migrations/meta/_journal.json',
    '.claude/settings.json',
    '.claude/agents/implementer.md',
    'server/.env',
    'server/.env.local',
    'client/pnpm-lock.yaml',
    'server/INSIGHTS.md',
    'CLAUDE.md',
    '/etc/hosts',
  ];
  for (const f of blocked) assert.notEqual(checkFile('Edit', f.startsWith('/') ? f : `${P}/${f}`, P), null, f);
  for (const f of ['server/src/modules/x/service.ts', 'client/src/app/page.tsx', 'server/.env.example', 'server/specs/M4.md']) {
    assert.equal(checkFile('Write', `${P}/${f}`, P), null, f);
  }
  assert.notEqual(check({ tool_name: 'Read', tool_input: { file_path: `${P}/server/.env` } }, P), null);
  assert.equal(check({ tool_name: 'Read', tool_input: { file_path: `${P}/server/src/app.ts` } }, P), null);
});

// ── implementer-stop-check ──────────────────────────────────────────────────
test('stop-check: porcelain parsing drops deletions and rename sources', () => {
  const out = ' M server/src/a.ts\0?? client/src/b.tsx\0 D server/src/gone.ts\0R  server/src/new.ts\0server/src/old.ts\0';
  assert.deepEqual(parsePorcelain(out), ['server/src/a.ts', 'client/src/b.tsx', 'server/src/new.ts']);
});

test('stop-check: packages to typecheck, with alias ripple', () => {
  assert.deepEqual(packagesToCheck(['server/src/vendor/shared/contracts/x.ts', 'docs/a.md']), ['reviewer-core', 'server']);
  assert.deepEqual(packagesToCheck(['reviewer-core/src/run.ts']), ['reviewer-core', 'server']);
  assert.deepEqual(packagesToCheck(['client/messages/en/agents.json', 'client/src/x.tsx']), ['client']);
  assert.deepEqual(packagesToCheck(['.claude/agents/implementation-planner.md', 'server/README.md']), []);
  assert.deepEqual(packagesToCheck(['mcp/src/server.ts', 'mcp/specs/M4-mcp.md']), ['mcp']);
});

test('stop-check: preloaded skills come from the real implementer.md', () => {
  assert.deepEqual(preloadedSkills(readFileSync(join(HERE, '..', 'implementer.md'), 'utf8')), [], 'skills load on demand per Skill map');
  assert.deepEqual(preloadedSkills(readFileSync(join(HERE, '..', 'architecture-reviewer.md'), 'utf8')), ['onion-architecture', 'frontend-ui-architecture']);
  assert.deepEqual(preloadedSkills('---\nname: x\nskills:\n  - a\n  - b\n---\nbody'), ['a', 'b']);
});

test('stop-check: Skill tool calls are read from the transcript', () => {
  const jsonl = [
    JSON.stringify({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Skill', input: { skill: 'drizzle-orm-patterns' } }] } }),
    JSON.stringify({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Read', input: { file_path: 'x' } }] } }),
    '{"partial":',
  ].join('\n');
  assert.deepEqual([...loadedSkills(jsonl)], ['drizzle-orm-patterns']);
});

test('stop-check: missing skills follow routing.json, security excluded', () => {
  const have = new Set(['onion-architecture', 'frontend-ui-architecture', 'zod']);
  const read = () => '';
  const missing = missingSkills(
    ['server/src/modules/agent-stats/repository.ts', 'server/src/modules/agent-stats/routes.ts', 'client/src/app/agents/page.tsx', 'docs/x.md'],
    routing, have, read,
  );
  assert.deepEqual(missing['server/src/modules/agent-stats/repository.ts'], ['drizzle-orm-patterns']);
  assert.deepEqual(missing['server/src/modules/agent-stats/routes.ts'], ['fastify-best-practices']);
  assert.deepEqual(missing['client/src/app/agents/page.tsx'].sort(), ['next-best-practices', 'react-best-practices']);
  assert.equal(missing['docs/x.md'], undefined);
  for (const skills of Object.values(missing)) assert.ok(!skills.includes('security'));
  const all = new Set([...have, 'drizzle-orm-patterns', 'fastify-best-practices', 'next-best-practices', 'react-best-practices']);
  assert.deepEqual(missingSkills(['server/src/modules/agent-stats/routes.ts'], routing, all, read), {});
});

// ── end-to-end through stdin, as Claude Code calls the hooks ────────────────
function runHook(script, input, env = {}) {
  return spawnSync('node', [join(HERE, script)], { input: JSON.stringify(input), encoding: 'utf8', env: { ...process.env, ...env } });
}

test('hooks: exit codes over stdin', () => {
  assert.equal(runHook('planner-readonly-bash.mjs', { tool_name: 'Bash', tool_input: { command: 'git log -1' } }).status, 0);
  const blocked = runHook('planner-readonly-bash.mjs', { tool_name: 'Bash', tool_input: { command: 'git push' } });
  assert.equal(blocked.status, 2);
  assert.match(blocked.stderr, /read-only/);
  const env = { CLAUDE_PROJECT_DIR: ROOT };
  assert.equal(runHook('implementer-guard.mjs', { tool_name: 'Bash', tool_input: { command: 'git status' }, cwd: ROOT }, env).status, 0);
  assert.equal(runHook('implementer-guard.mjs', { tool_name: 'Bash', tool_input: { command: 'git commit -m x' }, cwd: ROOT }, env).status, 2);
  assert.equal(runHook('implementer-guard.mjs', { tool_name: 'Edit', tool_input: { file_path: join(ROOT, '.claude/settings.json') } }, env).status, 2);
});

// ── S1: shared changes ──────────────────────────────────────────────────────
test('planner: /dev/null followed directly by ; | && is allowed, real files still blocked', () => {
  for (const cmd of ['grep x a 2>/dev/null; ls', 'grep x a 2>/dev/null| head', 'ls 2>/dev/null&& pwd', 'ls >/dev/null']) {
    assert.equal(checkCommand(cmd), null, cmd);
  }
  for (const cmd of ['ls >/dev/nullx', 'ls 2>/dev/null.txt', 'pnpm lint:arch', 'cd server && pnpm typecheck']) {
    assert.notEqual(checkCommand(cmd), null, cmd);
  }
});

test('planner: allowSegment extends the allowlist per segment only', () => {
  const allowSegment = (w) => w[0] === 'pnpm' && w[1] === 'lint:arch';
  assert.equal(checkCommand('cd server && pnpm lint:arch', { allowSegment }), null);
  assert.notEqual(checkCommand('pnpm lint:arch && rm x', { allowSegment }), null);
  assert.notEqual(checkCommand('pnpm lint:arch > out.txt', { allowSegment }), null);
});

const line = (o) => JSON.stringify(o);
const T_BRIEF = line({ type: 'user', message: { role: 'user', content: 'Verify this plan:\n**S1 [server] Add route**\n**S2 [client] Add tab**' } });
const T_SKILL = line({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Skill', input: { skill: 'zod' } }] } });
const T_BASH = (command) => line({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Bash', input: { command } }] } });
const T_TEXT = (text) => line({ type: 'assistant', message: { content: [{ type: 'text', text }] } });
const T_HANDBACK = (message) => line({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'SubagentHandback', input: { message } }] } });

test('transcript: tool uses, brief and both final-report shapes', () => {
  const jsonl = [T_BRIEF, T_SKILL, T_BASH('cd server && pnpm lint:arch'), T_TEXT('working…'), T_HANDBACK('## Report A'), '{"partial":'].join('\n');
  assert.deepEqual(toolUses(jsonl).map((t) => t.name), ['Skill', 'Bash', 'SubagentHandback']);
  assert.match(firstUserText(jsonl), /\*\*S1 \[server\]/);
  assert.equal(finalReport(jsonl), '## Report A');
  assert.equal(finalReport([T_BRIEF, T_TEXT('## Report B')].join('\n')), '## Report B');
  assert.equal(finalReport(T_BRIEF), '');
  assert.equal(firstUserText(line({ type: 'user', message: { role: 'user', content: [{ type: 'text', text: 'array brief' }] } })), 'array brief');
  assert.deepEqual([...loadedSkills(jsonl)], ['zod']);
});

// ── S2: reviewer-readonly-bash ──────────────────────────────────────────────
test('reviewer bash, arch profile', () => {
  for (const cmd of [
    'cd server && pnpm lint:arch',
    'cd server && pnpm exec depcruise src --config .dependency-cruiser.cjs --no-ignore-known --output-type err',
    'cd server && pnpm exec depcruise src --config=.dependency-cruiser.cjs --output-type=json',
    'git diff origin/main...HEAD --name-only',
    'git diff origin/main...HEAD -- server/.dependency-cruiser-known-violations.json | head -40',
  ]) assert.equal(checkReviewerCommand(cmd, 'arch'), null, cmd);
  for (const cmd of [
    'cd server && pnpm test',
    'cd server && pnpm exec depcruise src --config .dependency-cruiser.cjs --output-to x.txt',
    'cd server && pnpm exec depcruise src --config .dependency-cruiser.cjs --output-type baseline > .dependency-cruiser-known-violations.json',
    'cd server && pnpm exec depcruise src --output-type baseline',
    'cd server && pnpm exec depcruise src -f out.txt',
    'pnpm install',
    'cd server && pnpm db:generate',
    'pnpm exec tsx x.ts',
    'cd client && pnpm typecheck',
  ]) assert.notEqual(checkReviewerCommand(cmd, 'arch'), null, cmd);
});

test('reviewer bash, verify profile', () => {
  for (const cmd of [
    'cd client && pnpm typecheck',
    "cd server && pnpm exec vitest run --exclude '**/*.it.test.ts'",
    'cd server && pnpm exec vitest run test/agent-stats-domain.test.ts --reporter=json',
    'cd reviewer-core && npm test',
    'cd reviewer-core && npm run typecheck',
    'cd server && pnpm lint:arch',
    'cd client && pnpm test 2>&1 | tail -30',
  ]) assert.equal(checkReviewerCommand(cmd, 'verify'), null, cmd);
  for (const cmd of [
    'cd client && pnpm exec vitest run -u',
    'cd client && pnpm exec vitest run --update',
    'cd client && pnpm exec vitest',
    'cd client && pnpm exec vitest run --outputFile=x.json',
    'cd client && pnpm exec vitest run --coverage',
    'cd e2e && npm run e2e:hermetic',
    'cd server && pnpm db:migrate',
    'cd client && pnpm dev',
    'DOCKER_HOST=x pnpm test',
    'cd server && pnpm test -- -u',
  ]) assert.notEqual(checkReviewerCommand(cmd, 'verify'), null, cmd);
});

test('reviewer bash: unknown or missing profile falls back to the planner allowlist', () => {
  assert.notEqual(checkReviewerCommand('cd server && pnpm lint:arch', undefined), null);
  assert.equal(checkReviewerCommand('git log -1', undefined), null);
  assert.equal(profileFromArgv(['node', 'x', '--profile', 'verify']), 'verify');
});

// ── S3: reviewer-stop-check ─────────────────────────────────────────────────
const VERIFY_BRIEF = '## Development Plan — x\n**S1 [server] Route** · Depends on: —\n**S2 [client] Tab** · Depends on: S1';
const matrix = (rows) => ['## Plan Verification Report', '### Matrix', '| ID | Source | Requirement | Method | Verdict | Evidence |', '|---|---|---|---|---|---|', ...rows].join('\n');

test('stop-check verifier: step ids and table parsing', () => {
  assert.deepEqual(stepIds(VERIFY_BRIEF), ['S1', 'S2']);
  assert.deepEqual(stepIds('no steps here'), []);
  assert.equal(tableRows(matrix(['| S1 | plan | a | Inspection | Met | `a.ts:1` |'])).length, 1);
  assert.match(section('## R\n### Findings\n| a |\n### Next\nx', 'Findings'), /\| a \|/);
});

test('stop-check verifier: complete report passes', () => {
  const r = matrix([
    '| S1 | plan S1 | route | Inspection | Met | `server/src/modules/x/routes.ts:12` |',
    '| **S2** | plan S2 | tab | Demonstration | Needs runtime | open the tab in the browser |',
    '| R1 | `server/specs/M2.md §API` | 200 | Test | Not met | `pnpm exec vitest run x` → 1 failed |',
  ]);
  assert.deepEqual(checkVerifierReport(r, VERIFY_BRIEF), []);
});

test('stop-check verifier: missing step, Met without evidence, unknown verdict', () => {
  const missing = checkVerifierReport(matrix(['| S1 | plan | a | Inspection | Met | `a.ts:3` |']), VERIFY_BRIEF);
  assert.equal(missing.length, 1);
  assert.match(missing[0], /S2/);
  const noEvidence = checkVerifierReport(matrix(['| S1 | plan | a | Inspection | Met | looks fine |', '| S2 | plan | b | Inspection | Met | `b.tsx:9` |']), VERIFY_BRIEF);
  assert.deepEqual(noEvidence.length, 1);
  assert.match(noEvidence[0], /S1: "Met" without evidence/);
  const unknown = checkVerifierReport(matrix(['| S1 | plan | a | Inspection | Done | `a.ts:3` |', '| S2 | plan | b | Inspection | Met | `b.tsx:9` |']), VERIFY_BRIEF);
  assert.match(unknown[0], /S1: verdict must be one of/);
  assert.deepEqual(checkVerifierReport(matrix(['| R1 | spec | x | Inspection | Partially met | `a.ts:2` |']), 'plan without steps'), []);
});

test('stop-check verifier: evidence is read from the Evidence column only; escaped pipes stay in their cell', () => {
  // Seen live: a backticked word in Requirement let "same as S1" pass as evidence.
  const borrowed = checkVerifierReport(matrix([
    '| S1 | plan | a | Inspection | Met | `a.ts:3` |',
    '| S2 | plan | b | Inspection | Met | `b.tsx:9` |',
    '| R6 | spec §Contracts | both copies, `nullish` | Inspection | Met | same as S1 |',
  ]), VERIFY_BRIEF);
  assert.equal(borrowed.length, 1);
  assert.match(borrowed[0], /R6: "Met" without evidence/);
  assert.deepEqual(cells('| O2 | out | x | Met | `git diff a b \\| grep -i x` → none |'), ['O2', 'out', 'x', 'Met', '`git diff a b \\| grep -i x` → none']);
  assert.deepEqual(checkVerifierReport(matrix([
    '| S1 | plan | a | Inspection | Met | `a.ts:3` |',
    '| S2 | plan | b | Inspection | Met | `b.tsx:9` |',
    '| O2 | plan Scope Out | no index | Inspection | Met | `git diff a b -- server \\| grep -in "index("` → no match |',
  ]), VERIFY_BRIEF), []);
  const headerless = '| S1 | plan | `a.ts:3` | Inspection | Met | looks fine |\n| S2 | plan | b | Inspection | Met | `b.tsx:9` |';
  assert.match(checkVerifierReport(headerless, VERIFY_BRIEF)[0], /S1: "Met" without evidence/);
});

test('stop-check arch: lint:arch required for server changes, findings need path:line', () => {
  const report = (rows) => ['## Architecture Review', '### Findings', '| ID | Severity | Location | Rule | Evidence | Why | Direction |', '|---|---|---|---|---|---|---|', ...rows, '### Pre-existing', '- none'].join('\n');
  assert.match(checkArchReport(report([]), { serverChanged: true, ranLint: false })[0], /lint:arch/);
  assert.deepEqual(checkArchReport(report([]), { serverChanged: false, ranLint: false }), []);
  assert.deepEqual(checkArchReport(report([]), { serverChanged: true, ranLint: undefined }), []);
  assert.deepEqual(checkArchReport(report(['| A1 | WARNING | `server/src/modules/x/routes.ts:42` | onion | `import db` | y | z |']), { serverChanged: true, ranLint: true }), []);
  const bad = checkArchReport(report(['| A2 | WARNING | routes file | onion | imports db | y | z |']), { serverChanged: true, ranLint: true });
  assert.match(bad[0], /A2 has no path:line/);
  const inWhy = checkArchReport(report(['| A3 | WARNING | routes file | onion | imports db | like `server/src/app.ts:1` | z |']), { serverChanged: true, ranLint: true });
  assert.match(inWhy[0], /A3 has no path:line/);
  assert.deepEqual(checkArchReport(report(['| A4 | WARNING | routes file | onion | `server/src/modules/x/routes.ts:7` imports db | y | z |']), { serverChanged: true, ranLint: true }), []);
  assert.deepEqual(checkArchReport(report(['| — | — | — | — | — | — | — |']), { serverChanged: true, ranLint: true }), []);
});

test('stop-check verifier over stdin (plain-text ending): blocks 3 times, then lets the agent stop', () => {
  const dir = mkdtempSync(join(tmpdir(), 'rsc-'));
  const transcript = join(dir, 't.jsonl');
  writeFileSync(transcript, [line({ type: 'user', message: { role: 'user', content: VERIFY_BRIEF } }), T_TEXT(matrix(['| S1 | plan | a | Inspection | Met | `a.ts:3` |']))].join('\n'));
  const agentId = `test-${process.pid}-${Date.now()}`;
  const run = (active) => spawnSync('node', [join(HERE, 'reviewer-stop-check.mjs'), '--agent', 'plan-verifier'], {
    input: JSON.stringify({ hook_event_name: 'SubagentStop', agent_id: agentId, agent_transcript_path: transcript, stop_hook_active: active }),
    encoding: 'utf8', env: { ...process.env, CLAUDE_PROJECT_DIR: ROOT },
  });
  const first = run(false);
  assert.equal(first.status, 2);
  assert.match(first.stderr, /S2/);
  assert.match(first.stderr, /Never invent evidence/);
  assert.equal(run(true).status, 2);
  assert.equal(run(true).status, 2);
  assert.equal(run(true).status, 0, 'fourth stop passes');
  const early = spawnSync('node', [join(HERE, 'reviewer-stop-check.mjs'), '--agent', 'plan-verifier'], {
    input: JSON.stringify({ agent_id: `${agentId}-b`, last_assistant_message: '## Clarification needed\nno plan', stop_hook_active: false }),
    encoding: 'utf8', env: { ...process.env, CLAUDE_PROJECT_DIR: ROOT },
  });
  assert.equal(early.status, 0);
  assert.equal(spawnSync('node', [join(HERE, 'reviewer-stop-check.mjs'), '--agent', 'plan-verifier'], { input: '{}', encoding: 'utf8' }).status, 0, 'fails open without report');
});

test('reviewer bash over stdin', () => {
  const run = (profile, command) => spawnSync('node', [join(HERE, 'reviewer-readonly-bash.mjs'), '--profile', profile], { input: JSON.stringify({ tool_name: 'Bash', tool_input: { command } }), encoding: 'utf8' });
  assert.equal(run('arch', 'cd server && pnpm lint:arch').status, 0);
  const blocked = run('arch', 'cd server && pnpm test');
  assert.equal(blocked.status, 2);
  assert.match(blocked.stderr, /read-only/);
  assert.equal(run('verify', 'cd server && pnpm test').status, 0);
});

// ── S4/S5: agent frontmatter contract (reads the real files) ────────────────
function frontmatter(md) {
  const fm = md.startsWith('---') ? md.slice(3, md.indexOf('\n---', 3)) : '';
  const field = (k) => (fm.match(new RegExp(`^${k}:[ \\t]*(.*)$`, 'm'))?.[1] ?? '').trim();
  return {
    name: field('name'),
    tools: field('tools').split(',').map((s) => s.trim()).filter(Boolean),
    skills: preloadedSkills(md),
    hookPaths: [...fm.matchAll(/\$CLAUDE_PROJECT_DIR\/([^"\s]+)/g)].map((m) => m[1]),
  };
}

test('agent contract: no nesting, read-only tool sets, hook paths exist, preloaded skills exist', () => {
  const AGENTS_DIR = join(HERE, '..');
  const agents = readdirSync(AGENTS_DIR).filter((f) => f.endsWith('.md') && f !== 'README.md');
  const READ_ONLY = {
    'architecture-reviewer': ['Read', 'Grep', 'Glob', 'Bash'],
    'plan-verifier': ['Read', 'Grep', 'Glob', 'Bash'],
    'correctness-reviewer': ['Read', 'Grep', 'Glob', 'Bash'],
    'implementation-planner': ['Read', 'Grep', 'Glob', 'Bash', 'Skill'],
    researcher: ['Read', 'Grep', 'Glob', 'Bash', 'WebSearch', 'WebFetch'],
  };
  const EXPECTED_SKILLS = {
    'architecture-reviewer': ['onion-architecture', 'frontend-ui-architecture'],
    'plan-verifier': [],
    'test-writer': [],
    'doc-writer': ['mermaid-diagram'],
    'implementation-planner': ['onion-architecture', 'frontend-ui-architecture', 'zod', 'postgresql-table-design'],
    'spec-creator': ['security'],
    implementer: [],
    'correctness-reviewer': [],
  };
  for (const file of agents) {
    const fm = frontmatter(readFileSync(join(AGENTS_DIR, file), 'utf8'));
    assert.equal(`${fm.name}.md`, file, `${file}: name matches file`);
    assert.ok(fm.tools.length > 0, `${file}: explicit tools allowlist`);
    assert.ok(!fm.tools.includes('Agent'), `${file}: no Agent tool`);
    if (READ_ONLY[fm.name]) {
      for (const t of fm.tools) assert.ok(READ_ONLY[fm.name].includes(t), `${file}: ${t} not allowed for a read-only agent`);
    }
    if (EXPECTED_SKILLS[fm.name]) assert.deepEqual(fm.skills, EXPECTED_SKILLS[fm.name], `${file}: preloaded skills`);
    for (const s of fm.skills) assert.ok(existsSync(join(ROOT, '.claude/skills', s, 'SKILL.md')), `${file}: skill ${s} exists`);
    for (const p of fm.hookPaths) assert.ok(existsSync(join(ROOT, p)), `${file}: hook ${p} exists`);
    // An agent without Write/Edit is read-only; with Bash that is only true if a hook guards Bash.
    if (fm.tools.includes('Bash') && !fm.tools.includes('Write') && !fm.tools.includes('Edit')) {
      assert.ok(fm.hookPaths.length > 0, `${file}: read-only agent with Bash needs a Bash PreToolUse hook`);
    }
  }
  for (const name of ['implementation-planner', 'architecture-reviewer', 'correctness-reviewer', 'plan-verifier', 'test-writer', 'doc-writer', 'spec-creator']) assert.ok(agents.includes(`${name}.md`), `${name}.md present`);
});

// ── S6: test-writer guard ───────────────────────────────────────────────────
test('test-writer guard: writes only to test paths', () => {
  const ok = [
    'client/src/app/agents/[id]/_components/StatsTab/StatsTab.test.tsx',
    'client/src/lib/format.test.ts',
    'client/src/test/render-helpers.tsx',
    'server/test/agent-stats.test.ts',
    'server/test/agent-stats.it.test.ts',
    'server/test/helpers/fake.ts',
    'server/src/modules/x/domain.test.ts',
    'reviewer-core/test/run.test.ts',
    'reviewer-core/src/select.test.ts',
  ];
  for (const f of ok) assert.deepEqual(checkTestWriterFile('Write', `${P}/${f}`, P, 'a1'), { block: null }, f);
  const blocked = [
    ['Write', 'client/src/app/x/_components/Y/Y.tsx'],
    ['Write', 'server/src/modules/x/service.ts'],
    ['Edit', 'client/package.json'],
    ['Edit', 'client/vitest.config.ts'],
    ['Write', 'e2e/specs/10-x.flow.json'],
    ['Write', '.claude/x.md'],
    ['Edit', 'server/src/db/migrations/0001_x.sql'],
    ['NotebookEdit', 'server/src/modules/x/service.ts'],
  ];
  for (const [tool, f] of blocked) assert.notEqual(checkTestWriterFile(tool, `${P}/${f}`, P, 'a1').block, null, `${tool} ${f}`);
});

test('test-writer guard: Edit on production source plants a mutant only with an agent_id', () => {
  assert.deepEqual(checkTestWriterFile('Edit', `${P}/server/src/modules/x/service.ts`, P, 'a1'), { block: null, snapshot: 'server/src/modules/x/service.ts' });
  assert.deepEqual(checkTestWriterFile('MultiEdit', `${P}/client/src/lib/x.ts`, P, 'a1'), { block: null, snapshot: 'client/src/lib/x.ts' });
  assert.match(checkTestWriterFile('Edit', `${P}/server/src/modules/x/service.ts`, P, undefined).block, /agent_id/);
  assert.deepEqual(checkTestWriterFile('Read', `${P}/server/src/app.ts`, P, undefined), { block: null });
  assert.notEqual(checkTestWriterFile('Read', `${P}/server/.env`, P, 'a1').block, null);
});

test('test-writer guard: Bash', () => {
  const ctx = { cwd: P, projectDir: P };
  for (const cmd of [
    'cd client && pnpm exec vitest run src/lib/format.test.ts',
    'cd server && pnpm typecheck',
    'cd reviewer-core && npx --no-install vitest run test/run.test.ts',
    'git diff -- server/src',
    'cd client && pnpm test 2>&1 | tail -20',
  ]) assert.equal(checkTestWriterBash(cmd, ctx), null, cmd);
  for (const cmd of [
    'cd client && pnpm add -D @testing-library/user-event',
    'pnpm install',
    'sed -i s/a/b/ client/src/lib/x.ts',
    'echo x > server/src/a.ts',
    'cat > client/src/x.test.ts <<EOF',
    'cd client && pnpm exec vitest run -u',
    'cd client && pnpm exec vitest run --update src/x.test.tsx',
    'git stash',
    'git checkout -- server/src/a.ts',
    'cd e2e && npm run e2e:hermetic',
    'cd e2e && npm test',
  ]) assert.notEqual(checkTestWriterBash(cmd, ctx), null, cmd);
});

// ── S6: stop-check profiles ─────────────────────────────────────────────────
test('stop-check: test-writer profile routes only test files, with its own exemptions and extras', () => {
  const tw = PROFILES['test-writer'];
  const none = new Set();
  const read = () => '';
  const m = missingSkills(
    ['client/src/app/agents/[id]/_components/StatsTab/StatsTab.test.tsx', 'server/test/a.test.ts', 'server/src/modules/x/routes.ts', 'docs/x.md'],
    routing, none, read, tw,
  );
  assert.deepEqual(m['client/src/app/agents/[id]/_components/StatsTab/StatsTab.test.tsx'].sort(), ['frontend-ui-architecture', 'react-testing-library']);
  assert.deepEqual(m['server/test/a.test.ts'], ['onion-architecture']);
  assert.equal(m['server/src/modules/x/routes.ts'], undefined, 'production paths are not the test-writer\'s');
  const have = new Set(['frontend-ui-architecture', 'react-testing-library', 'onion-architecture']);
  assert.deepEqual(missingSkills(['client/src/lib/a.test.ts', 'server/test/a.test.ts'], routing, have, read, tw), {});
  // default profile unchanged
  assert.deepEqual(missingSkills(['server/src/modules/x/routes.ts'], routing, new Set(['onion-architecture', 'zod']), read), { 'server/src/modules/x/routes.ts': ['fastify-best-practices'] });
});

test('stop-check: unit test files grouped per package, integration tests dropped', () => {
  assert.deepEqual(testFilesByPackage([
    'client/src/lib/a.test.ts', 'client/src/app/x/X.test.tsx', 'server/test/b.test.ts', 'server/test/c.it.test.ts',
    'server/test/helpers/fake.ts', 'reviewer-core/test/d.test.ts', 'server/src/modules/x/service.ts',
  ]), { client: ['src/lib/a.test.ts', 'src/app/x/X.test.tsx'], server: ['test/b.test.ts'], 'reviewer-core': ['test/d.test.ts'] });
  assert.equal(agentFromArgv(['node', 'x']), 'implementer');
  assert.equal(agentFromArgv(['node', 'x', '--agent', 'test-writer']), 'test-writer');
});

test('snapshots: first snapshot wins, restore puts the original back, clear removes them', () => {
  const repo = mkdtempSync(join(tmpdir(), 'snap-repo-'));
  const base = mkdtempSync(join(tmpdir(), 'snap-base-'));
  const rel = 'server/src/modules/x/service.ts';
  spawnSync('mkdir', ['-p', join(repo, 'server/src/modules/x')]);
  writeFileSync(join(repo, rel), 'original');
  assert.equal(takeSnapshot(repo, rel, 'agent-1', base), true);
  writeFileSync(join(repo, rel), 'mutant 1');
  assert.equal(takeSnapshot(repo, rel, 'agent-1', base), false, 'second edit keeps the original snapshot');
  writeFileSync(join(repo, rel), 'mutant 2');
  assert.deepEqual(restoreSnapshots(repo, 'agent-1', base), [rel]);
  assert.equal(readFileSync(join(repo, rel), 'utf8'), 'original');
  assert.deepEqual(restoreSnapshots(repo, 'agent-1', base), [], 'nothing to restore when identical');
  assert.deepEqual(restoreSnapshots(repo, 'other-agent', base), [], 'snapshots are per agent');
  writeFileSync(join(snapshotDir('agent-1', base), encodeURIComponent('../escape.ts')), 'x');
  restoreSnapshots(repo, 'agent-1', base);
  assert.ok(!existsSync(join(repo, '..', 'escape.ts')), 'never writes outside the repo');
  clearSnapshots('agent-1', base);
  assert.ok(!existsSync(snapshotDir('agent-1', base)));
});

test('test-writer hooks over stdin: guard snapshots a mutant, stop check restores it and tells the agent once', () => {
  const repo = mkdtempSync(join(tmpdir(), 'tw-repo-'));
  const rel = 'client/src/lib/format.ts';
  spawnSync('mkdir', ['-p', join(repo, 'client/src/lib')]);
  writeFileSync(join(repo, rel), 'export const f = (n) => n + 1;\n');
  spawnSync('git', ['init', '-q'], { cwd: repo });
  const agentId = `tw-${process.pid}-${Date.now()}`;
  const env = { ...process.env, CLAUDE_PROJECT_DIR: repo };
  const guard = (tool, file, id = agentId) => spawnSync('node', [join(HERE, 'test-writer-guard.mjs')], { input: JSON.stringify({ tool_name: tool, tool_input: { file_path: join(repo, file) }, agent_id: id }), encoding: 'utf8', env });
  assert.equal(guard('Edit', rel).status, 0);
  assert.ok(existsSync(join(snapshotDir(agentId), encodeURIComponent(rel))), 'snapshot taken before the mutant edit');
  assert.equal(guard('Write', rel).status, 2, 'Write on production code is never allowed');
  assert.equal(guard('Edit', rel, null).status, 2, 'no agent_id → no mutant');
  writeFileSync(join(repo, rel), 'export const f = (n) => n - 1;\n'); // the mutant the agent forgot to revert
  const stop = (active) => spawnSync('node', [join(HERE, 'implementer-stop-check.mjs'), '--agent', 'test-writer'], { input: JSON.stringify({ agent_id: agentId, stop_hook_active: active }), encoding: 'utf8', env });
  const first = stop(false);
  assert.equal(first.status, 2);
  assert.match(first.stderr, /restored from snapshots/);
  assert.match(first.stderr, /client\/src\/lib\/format\.ts/);
  assert.equal(readFileSync(join(repo, rel), 'utf8'), 'export const f = (n) => n + 1;\n');
  assert.equal(stop(true).status, 0, 'clean after the restore');
  assert.ok(!existsSync(snapshotDir(agentId)), 'snapshots cleared on a clean stop');
});

// ── S8: doc-writer guard ────────────────────────────────────────────────────
test('doc-writer guard: Markdown only where docs live', () => {
  for (const f of [
    'server/docs/agent-stats.md', 'client/docs/adr/0001-x.md', 'docs/agent-stats.md', 'docs/README.md', 'docs/adr/0001-x.md',
    'client/README.md', 'README.md', 'server/src/modules/repo-intel/README.md', 'client/src/vendor/ui/README.md',
    'docs/agent-prompts/README.md',
  ]) {
    assert.equal(isDocPath(f), true, f);
    assert.equal(checkDocWriterFile('Write', `${P}/${f}`, P), null, f);
  }
  for (const f of [
    'docs/specs/M3-x.md', 'server/specs/M1-run-cost.md', 'client/specs/README.md', 'docs/agent-prompts/general-reviewer.md',
    'docs/agent-prompts/choosing-a-model.md', 'CLAUDE.md', 'server/CLAUDE.md', 'server/INSIGHTS.md', 'server/src/app.ts',
    '.claude/agents/README.md', 'server/clones/acme/repo/README.md', 'server/fixtures/skills/README.md',
    'e2e/design-specs/README.md', 'server/docs/diagram.svg', 'client/node_modules/x/README.md',
  ]) assert.notEqual(checkDocWriterFile('Edit', `${P}/${f}`, P), null, f);
  assert.notEqual(checkDocWriterFile('Read', `${P}/server/.env`, P), null);
  assert.equal(checkDocWriterFile('Read', `${P}/server/src/app.ts`, P), null);
});

// ── S8: doc-writer claim grounding ──────────────────────────────────────────
test('doc-writer claims: span classification', () => {
  const cases = {
    'server/src/app.ts': 'path', 'server/src/app.ts:42': 'path', 'src/lib/api.ts': 'path', 'routing.json': 'path',
    '/agents/:id/stats': 'route', '@devdigest/shared': 'alias',
    assemblePrompt: 'identifier', 'useAgentStats()': 'identifier', NEXT_PUBLIC_API_BASE: 'identifier', 'PROFILES.implementer': 'identifier',
  };
  for (const [span, kind] of Object.entries(cases)) assert.equal(classifySpan(span)?.kind, kind, span);
  for (const span of ['<module>/docs', 'pnpm test', 'Met', 'pnpm', 'client/src/**/*.test.ts', 'https://x.dev/a', '--ignore-known', 'KEY=value', '…', 'PASS']) {
    assert.equal(classifySpan(span), null, span);
  }
  assert.equal(classifySpan('server/src/app.ts:10-20').value, 'server/src/app.ts');
});

test('doc-writer claims: fenced blocks skipped, only added lines checked', () => {
  const md = ['# T', 'Uses `assemblePrompt` and `server/src/app.ts`.', '```mermaid', 'flowchart LR', '  A[`fooBarQux`]', '```', 'Old `oldThing()` line'].join('\n');
  assert.deepEqual(extractClaims(md).map((c) => c.span), ['assemblePrompt', 'server/src/app.ts', 'oldThing()']);
  assert.deepEqual(extractClaims(md, new Set([2])).map((c) => c.span), ['assemblePrompt', 'server/src/app.ts']);
  assert.deepEqual([...addedLines('@@ -3,0 +4,2 @@\n+a\n+b\n@@ -10 +12 @@\n-x\n+y\n')].sort((a, b) => a - b), [4, 5, 12]);
  const fake = { pathExists: (v) => v === 'server/src/app.ts', codeHas: (t) => ['assemblePrompt', 'PROFILES', 'implementer', '/agents/:id'].includes(t) };
  const claims = extractClaims('`assemblePrompt` `fooBarBaz` `server/src/app.ts` `server/src/nope.ts` `PROFILES.implementer` `/agents/:id` `/nope/route`');
  assert.deepEqual(unresolved(claims, 'docs/x.md', fake).map((c) => c.span), ['fooBarBaz', 'server/src/nope.ts', '/nope/route']);
});

test('doc-writer stop check over stdin in a temp git repo', () => {
  const repo = mkdtempSync(join(tmpdir(), 'dw-repo-'));
  const git = (...a) => spawnSync('git', a, { cwd: repo, encoding: 'utf8' });
  spawnSync('mkdir', ['-p', join(repo, 'src'), join(repo, 'docs')]);
  writeFileSync(join(repo, 'src/app.ts'), "export function assemblePrompt() {}\napp.get('/agents/:id', h);\n");
  writeFileSync(join(repo, 'README.md'), '# R\nLegacy `legacyMissingThing()` claim.\n');
  git('init', '-q');
  git('-c', 'user.email=t@t', '-c', 'user.name=t', 'add', '.');
  git('-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-qm', 'init');
  const env = { ...process.env, CLAUDE_PROJECT_DIR: repo };
  const agentId = `dw-${process.pid}-${Date.now()}`;
  const stop = () => spawnSync('node', [join(HERE, 'doc-writer-stop-check.mjs')], { input: JSON.stringify({ agent_id: agentId }), encoding: 'utf8', env });

  writeFileSync(join(repo, 'README.md'), '# R\nLegacy `legacyMissingThing()` claim.\nSee `assemblePrompt` in `src/app.ts`.\n');
  assert.equal(stop().status, 0, 'old lines in a tracked file are not re-checked');

  writeFileSync(join(repo, 'docs/feature.md'), [
    '# Feature', '`assemblePrompt` builds it (`src/app.ts:1`), served at `/agents/:id`.', 'Also `fooBarBaz` in `src/nope.ts`.',
    'Placeholders like `<module>/docs` and commands like `pnpm test` are skipped.', '```mermaid', 'flowchart LR', '  A[fooBarQux]', '```',
  ].join('\n'));
  const r = stop();
  assert.equal(r.status, 2);
  assert.match(r.stderr, /docs\/feature\.md/);
  assert.match(r.stderr, /fooBarBaz/);
  assert.match(r.stderr, /src\/nope\.ts/);
  assert.doesNotMatch(r.stderr, /fooBarQux|assemblePrompt|legacyMissingThing/);
  writeFileSync(join(repo, 'docs/feature.md'), '# Feature\n`assemblePrompt` builds it (`src/app.ts:1`), served at `/agents/:id`.\n');
  assert.equal(stop().status, 0, 'passes once the claims are fixed');
});

test('doc-writer claims: calibration rules from real docs (skips and shorthand paths)', () => {
  for (const span of ['~/.devdigest/secrets.json', 'pgvector/pgvector:pg16', 'pipeline/{full,incremental}.ts', 'CRITICAL/WARNING/SUGGESTION']) {
    assert.equal(classifySpan(span), null, span);
  }
  const files = () => ['client/src/vendor/ui/index.ts', 'server/src/modules/reviews/run-executor.ts', 'server/test/a.it.test.ts', 'reviewer-core/src/prompt.ts'];
  const existing = new Set(['client/src/lib/api.ts', 'server/src/app.ts']);
  const ctx = { exists: (rel) => existing.has(rel), files };
  assert.equal(pathResolves('src/lib/api.ts', 'client/README.md', ctx), true, 'module-relative');
  assert.equal(pathResolves('server/src/app.ts:12', 'docs/x.md', ctx), false, 'line suffix is stripped by classifySpan, not here');
  assert.equal(pathResolves('server/src/app.ts', 'docs/x.md', ctx), true);
  assert.equal(pathResolves('modules/reviews/run-executor.ts', 'server/README.md', ctx), true, 'shorthand suffix');
  assert.equal(pathResolves('.it.test.ts', 'TESTING.md', ctx), true, 'extension pattern');
  assert.equal(pathResolves('../reviewer-core/src', 'server/README.md', ctx), true, 'relative folder');
  assert.equal(pathResolves('src/vendor/ui', 'client/src/vendor/ui/README.md', ctx), true, 'folder');
  assert.equal(pathResolves('reviewer-core/prompt.ts', 'server/README.md', ctx), false, 'imprecise path stays flagged');
});

// ── S11 fix: checks run at hand-back (PreToolUse SubagentHandback), not after delivery ──
test('hook-input: report and transcript for both events', () => {
  const pre = { hook_event_name: 'PreToolUse', tool_name: 'SubagentHandback', agent_id: 'abc', transcript_path: '/p/proj/sess-1.jsonl', tool_input: { message: '## R' } };
  assert.equal(isHandback(pre), true);
  assert.equal(agentTranscriptPath(pre), '/p/proj/sess-1/subagents/agent-abc.jsonl');
  assert.equal(agentTranscriptPath({ ...pre, agent_transcript_path: '/x.jsonl' }), '/x.jsonl');
  assert.equal(agentTranscriptPath({ transcript_path: '/p/s.jsonl' }), null);
  assert.equal(hookReport(pre, ''), '## R');
  const stop = { hook_event_name: 'SubagentStop', last_assistant_message: null };
  assert.equal(hookReport(stop, [T_BRIEF, T_HANDBACK('## From transcript')].join('\n')), '## From transcript');
  assert.equal(hookReport({ ...stop, last_assistant_message: '## Plain' }, ''), '## Plain');
  assert.equal(afterHandback(stop, [T_BRIEF, T_HANDBACK('x')].join('\n')), true);
  assert.equal(afterHandback(stop, [T_BRIEF, T_TEXT('done')].join('\n')), false);
  assert.equal(afterHandback(pre, [T_BRIEF, T_HANDBACK('x')].join('\n')), false, 'the hand-back check itself always runs');
});

function fakeSession(lines) {
  const dir = mkdtempSync(join(tmpdir(), 'sess-'));
  const agentId = `ag-${process.pid}-${Math.random().toString(36).slice(2)}`;
  spawnSync('mkdir', ['-p', join(dir, 'sess', 'subagents')]);
  writeFileSync(join(dir, 'sess', 'subagents', `agent-${agentId}.jsonl`), lines.join('\n'));
  return { transcript_path: join(dir, 'sess.jsonl'), agent_id: agentId };
}

test('plan-verifier over stdin: hand-back with a missing step is blocked before delivery; stop after delivery is a no-op', () => {
  const sess = fakeSession([line({ type: 'user', message: { role: 'user', content: VERIFY_BRIEF } })]);
  const run = (input) => spawnSync('node', [join(HERE, 'reviewer-stop-check.mjs'), '--agent', 'plan-verifier'], { input: JSON.stringify(input), encoding: 'utf8', env: { ...process.env, CLAUDE_PROJECT_DIR: ROOT } });
  const bad = matrix(['| S1 | plan | a | Inspection | Met | `a.ts:3` |']);
  const good = matrix(['| S1 | plan | a | Inspection | Met | `a.ts:3` |', '| S2 | plan | b | Inspection | Not met | `b.tsx:4` |']);
  const pre = (message) => ({ hook_event_name: 'PreToolUse', tool_name: 'SubagentHandback', tool_input: { message }, ...sess });
  const blocked = run(pre(bad));
  assert.equal(blocked.status, 2);
  assert.match(blocked.stderr, /S2/);
  assert.equal(run(pre(good)).status, 0);
  // after delivery: SubagentStop sees the hand-back as the last tool use and does nothing, even for a bad report
  const atp = join(dirname(sess.transcript_path), 'sess', 'subagents', `agent-${sess.agent_id}.jsonl`);
  writeFileSync(atp, [line({ type: 'user', message: { role: 'user', content: VERIFY_BRIEF } }), T_HANDBACK(bad)].join('\n'));
  assert.equal(run({ hook_event_name: 'SubagentStop', agent_id: sess.agent_id, agent_transcript_path: atp, stop_hook_active: false }).status, 0);
});

test('plan-verifier over stdin: hand-back blocks stop after 3 attempts', () => {
  const sess = fakeSession([line({ type: 'user', message: { role: 'user', content: VERIFY_BRIEF } })]);
  const run = () => spawnSync('node', [join(HERE, 'reviewer-stop-check.mjs'), '--agent', 'plan-verifier'], {
    input: JSON.stringify({ hook_event_name: 'PreToolUse', tool_name: 'SubagentHandback', tool_input: { message: matrix([]) }, ...sess }),
    encoding: 'utf8', env: { ...process.env, CLAUDE_PROJECT_DIR: ROOT },
  });
  assert.deepEqual([run().status, run().status, run().status, run().status], [2, 2, 2, 0]);
});

test('test-writer over stdin: hand-back restores a forgotten mutant and blocks once; stop after delivery only restores', () => {
  const repo = mkdtempSync(join(tmpdir(), 'tw2-repo-'));
  const rel = 'client/src/lib/format.ts';
  spawnSync('mkdir', ['-p', join(repo, 'client/src/lib')]);
  writeFileSync(join(repo, rel), 'export const f = (n) => n + 1;\n');
  spawnSync('git', ['init', '-q'], { cwd: repo });
  const sess = fakeSession([line({ type: 'user', message: { role: 'user', content: 'cover f' } })]);
  const env = { ...process.env, CLAUDE_PROJECT_DIR: repo };
  const guard = () => spawnSync('node', [join(HERE, 'test-writer-guard.mjs')], { input: JSON.stringify({ tool_name: 'Edit', tool_input: { file_path: join(repo, rel) }, agent_id: sess.agent_id }), encoding: 'utf8', env });
  const check = (input) => spawnSync('node', [join(HERE, 'implementer-stop-check.mjs'), '--agent', 'test-writer'], { input: JSON.stringify(input), encoding: 'utf8', env });
  assert.equal(guard().status, 0);
  writeFileSync(join(repo, rel), 'export const f = (n) => n - 1;\n');
  const pre = { hook_event_name: 'PreToolUse', tool_name: 'SubagentHandback', tool_input: { message: '## Test Report' }, ...sess };
  const first = check(pre);
  assert.equal(first.status, 2);
  assert.match(first.stderr, /restored from snapshots/);
  assert.equal(readFileSync(join(repo, rel), 'utf8'), 'export const f = (n) => n + 1;\n');
  assert.ok(!existsSync(snapshotDir(sess.agent_id)), 'snapshots cleared right after the restore');
  assert.equal(check(pre).status, 0, 'second hand-back passes');
  // a new mutant planted after the hand-back passed is still restored by the stop hook, which never blocks
  assert.equal(guard().status, 0);
  writeFileSync(join(repo, rel), 'export const f = () => 0;\n');
  const atp = join(dirname(sess.transcript_path), 'sess', 'subagents', `agent-${sess.agent_id}.jsonl`);
  writeFileSync(atp, [line({ type: 'user', message: { role: 'user', content: 'cover f' } }), T_HANDBACK('## Test Report')].join('\n'));
  assert.equal(check({ hook_event_name: 'SubagentStop', agent_id: sess.agent_id, agent_transcript_path: atp, stop_hook_active: false }).status, 0);
  assert.equal(readFileSync(join(repo, rel), 'utf8'), 'export const f = (n) => n + 1;\n');
});

test('agent contract: every agent with a finish check also runs it at hand-back', () => {
  for (const name of ['implementer', 'test-writer', 'architecture-reviewer', 'correctness-reviewer', 'plan-verifier', 'doc-writer', 'implementation-planner', 'spec-creator']) {
    const md = readFileSync(join(HERE, '..', `${name}.md`), 'utf8');
    const fm = md.slice(3, md.indexOf('\n---', 3));
    const stopCmd = fm.split('\n  Stop:')[1]?.match(/command: (.+)/)?.[1];
    const pre = fm.split('\n  Stop:')[0];
    assert.ok(stopCmd, `${name}: has a Stop check`);
    assert.match(pre, /matcher: SubagentHandback\n\s+hooks:\n\s+- type: command\n\s+command: (.+)/, `${name}: SubagentHandback hook`);
    assert.equal(pre.match(/matcher: SubagentHandback\n\s+hooks:\n\s+- type: command\n\s+command: (.+)/)[1], stopCmd, `${name}: same command at hand-back and stop`);
  }
});

// ── implementation-planner: plan check ──────────────────────────────────────
// A technical plan (no spec to read); spec-backed plans are tested at the end of the file.
const PLAN = (questions, { reqs = false } = {}) =>
  ['## Development Plan — x', 'Spec: none — technical (rename) · Branch `b`', reqs ? '### Requirements check\nNo issues found' : '',
    '### Steps\n**S1 [server] a**', '- Covers: technical — rename', '### Questions for the user', ...questions, '### Notes for reviewers\n- none'].join('\n');
const Q_MODE = '1. Execution mode? — one package. Options: a) Single agent (Recommended) b) Multi-agent: implementer → plan-verifier';

test('planner check: a technical plan with the execution mode as Q1 passes', () => {
  assert.deepEqual(checkPlanReport(PLAN([Q_MODE, '2. Empty state? Options: a) hide (Recommended) b) show'])), []);
  assert.deepEqual(checkPlanReport(PLAN(['**Q1** Execution mode? Options: a) Multi-agent (Recommended) b) single-agent'])), []);
  assert.match(firstQuestion('intro\n1. first\n   more\n2. second'), /first\n   more$/);
});

test('planner check: missing sections, wrong Q1, one-sided options or no recommendation are blocked', () => {
  assert.match(checkPlanReport(PLAN([Q_MODE], { reqs: true })).join('\n'), /Remove "Requirements check"/);
  assert.match(checkPlanReport('## Development Plan — x\n### Requirements check\nNo issues found').join('\n'), /Questions for the user/);
  assert.match(checkPlanReport(PLAN(['1. Empty state? Options: a) hide (Recommended) b) show', Q_MODE.replace('1.', '2.')])).join('\n'), /Q1 must be the execution mode/);
  assert.match(checkPlanReport(PLAN(['1. Execution mode? Options: a) Single agent (Recommended)'])).join('\n'), /both options/);
  assert.match(checkPlanReport(PLAN(['1. Execution mode? Options: a) Single agent b) Multi-agent'])).join('\n'), /\(Recommended\)/);
});

test('planner check over stdin: bad hand-back blocked, Spec needed passes, stop after delivery is a no-op', () => {
  const sess = fakeSession([line({ type: 'user', message: { role: 'user', content: 'plan X' } })]);
  const run = (input) => spawnSync('node', [join(HERE, 'planner-stop-check.mjs')], { input: JSON.stringify(input), encoding: 'utf8' });
  const pre = (message) => ({ hook_event_name: 'PreToolUse', tool_name: 'SubagentHandback', tool_input: { message }, ...sess });
  const blocked = run(pre(PLAN([])));
  assert.equal(blocked.status, 2);
  assert.match(blocked.stderr, /Plan check 1\/3 failed/);
  assert.equal(run(pre(PLAN([Q_MODE]))).status, 0);
  assert.equal(run(pre('## Spec needed\nNo spec.\nNext: run spec-creator with the task.')).status, 0);
  assert.equal(run(pre('## Clarification needed\nNo spec.\n1. Which page?')).status, 2, 'the planner no longer asks what to build');
  const atp = join(dirname(sess.transcript_path), 'sess', 'subagents', `agent-${sess.agent_id}.jsonl`);
  writeFileSync(atp, [line({ type: 'user', message: { role: 'user', content: 'plan X' } }), T_HANDBACK(PLAN([]))].join('\n'));
  assert.equal(run({ hook_event_name: 'SubagentStop', agent_id: sess.agent_id, agent_transcript_path: atp, stop_hook_active: false }).status, 0);
  assert.equal(run({}).status, 0, 'fails open without a report');
});

// ── pr-self-review security findings (2026-11-30) ──────────────────────────
test('guards: protected paths match case-insensitively (default macOS filesystem)', () => {
  for (const p of ['docs/Specs/pr-self-review.md', 'docs/Agent-Prompts/security-reviewer.md', '.Claude/agents/README.md', 'Server/Clones/x/README.md', 'server/Claude.md']) {
    assert.ok(checkDocWriterFile('Write', p, ROOT), `doc-writer blocks ${p}`);
  }
  assert.equal(checkDocWriterFile('Write', 'docs/agent-prompts/README.md', ROOT), null);
  assert.equal(checkDocWriterFile('Write', 'server/docs/Flow.md', ROOT), null);
  assert.ok(isDocPath('Docs/guide.md'), 'an allowed doc path in another case stays allowed');
  for (const p of ['.CLAUDE/settings.json', 'server/src/db/Migrations/0001.sql', 'server/INSIGHTS.MD', 'server/.ENV']) {
    assert.ok(checkFile('Write', p, ROOT), `checkFile blocks ${p}`);
  }
  assert.ok(checkFile('Read', 'server/.Env', ROOT));
  assert.ok(checkBash('cat server/.ENV'));
  assert.ok(checkBash('echo x > .Claude/agents/a.md'));
});

test('guards: Grep cannot read .env files', () => {
  assert.match(checkGrep({ pattern: 'KEY', path: 'server/.env' }, ROOT), /\.env/);
  assert.match(checkGrep({ pattern: 'KEY', path: join(ROOT, 'server', '.ENV') }, ROOT), /\.env/);
  assert.match(checkGrep({ pattern: 'KEY', path: 'server', glob: '.env*' }, ROOT), /\.env/);
  assert.match(checkGrep({ pattern: 'KEY', glob: '**/.env' }, ROOT), /\.env/);
  assert.match(checkGrep({ pattern: 'x', path: '/etc' }, ROOT), /outside the repository/);
  assert.equal(checkGrep({ pattern: 'KEY', path: 'server/.env.example' }, ROOT), null);
  assert.equal(checkGrep({ pattern: 'KEY', glob: '.env.example' }, ROOT), null);
  assert.equal(checkGrep({ pattern: 'routes', path: 'server/src', glob: '*.ts' }, ROOT), null);
  assert.match(check({ tool_name: 'Grep', tool_input: { pattern: 'KEY', path: 'server/.env' } }, ROOT), /\.env/);
  for (const [script, extra] of [['implementer-guard.mjs', {}], ['test-writer-guard.mjs', { agent_id: 'a1' }], ['doc-writer-guard.mjs', {}], ['spec-creator-guard.mjs', {}]]) {
    const r = spawnSync('node', [join(HERE, script)], {
      input: JSON.stringify({ tool_name: 'Grep', tool_input: { pattern: 'KEY', path: 'server/.env' }, ...extra }),
      encoding: 'utf8', env: { ...process.env, CLAUDE_PROJECT_DIR: ROOT },
    });
    assert.equal(r.status, 2, `${script} blocks Grep on server/.env`);
  }
});

test('agent contract: every agent with a file guard also routes Grep through it', () => {
  for (const name of ['implementer', 'test-writer', 'doc-writer', 'spec-creator']) {
    const md = readFileSync(join(HERE, '..', `${name}.md`), 'utf8');
    assert.match(md, /matcher: [\w|]*\bRead\|Grep\b/, `${name}: file-guard matcher includes Grep`);
  }
});

test('planner bash: uniq output operand and every sort -o form are blocked', () => {
  assert.match(checkCommand('echo x | uniq - scripts/dev.sh'), /uniq/);
  assert.match(checkCommand('uniq a.txt b.txt'), /uniq/);
  assert.equal(checkCommand('sort a.txt | uniq -c'), null);
  assert.equal(checkCommand('uniq -f 1 a.txt'), null);
  assert.deepEqual(uniqOperands(['-f', '2', '-c', 'in.txt']), ['in.txt']);
  for (const c of ['sort -oout.txt a', 'sort -uo out.txt a', 'sort -o out.txt a', 'sort --output=x a', 'sort --o=x a']) {
    assert.match(checkCommand(c), /^sort -\S* is not on the read-only flag allowlist/, c);
  }
  assert.equal(checkCommand('sort -u -k2 a.txt'), null);
});

test('bash guards: shell expansion that could rebuild blocked flags is refused', () => {
  for (const c of ['cd server && pnpm exec vitest run {-u,x}', 'cd server && pnpm exec vitest run --exclude=x${IFS}-u', "sort -$'\\x6f' out a", 'cd server && pnpm exec vitest run "$X"']) {
    assert.ok(checkReviewerCommand(c, 'verify'), c);
  }
  assert.match(shellExpansion('ls {a,b}'), /brace/);
  assert.match(shellExpansion('cat $HOME/x'), /\$/);
  assert.equal(shellExpansion("grep -n 'foo$' a.ts"), null);
  assert.equal(shellExpansion('grep -n "foo$" a.ts'), null);
  assert.equal(shellExpansion("grep -rn 'a{1,2}' src"), null);
  assert.equal(shellExpansion('git log @{u}..HEAD'), null);
  assert.equal(checkCommand('git diff origin/main...HEAD --name-only'), null);
});

test('reviewer bash: a vitest value flag never swallows a following flag', () => {
  for (const c of ['cd server && pnpm exec vitest run -t -u', 'cd server && pnpm exec vitest run --exclude --outputFile=/tmp/x', 'cd server && pnpm exec vitest run --testNamePattern --update']) {
    assert.ok(checkReviewerCommand(c, 'verify'), c);
  }
  assert.equal(checkReviewerCommand("cd server && pnpm exec vitest run -t 'counts findings'", 'verify'), null);
  assert.equal(checkReviewerCommand("cd server && pnpm exec vitest run --exclude '**/*.it.test.ts'", 'verify'), null);
});

// ── pr-self-review security findings, second pass (2026-11-30) ─────────────
test('planner bash: git grep pager option is refused in every form', () => {
  for (const c of ["git grep -O'true' x", "git grep -iO'true' x", 'git grep -Otrue x', "git grep --open='true' x", 'git grep --op x']) {
    assert.match(checkCommand(c), /git grep -O/, c);
  }
  assert.equal(checkCommand('git grep -n -i -e foo -- src'), null);
});

test('planner bash: zsh glob qualifiers, =(…) and subshells are refused; quoted or escaped parens are fine', () => {
  for (const c of ["ls *(e:'touch x':)", 'cat =(touch x)', '(cd server && ls)']) assert.match(checkCommand(c), /unquoted \(/, c);
  assert.equal(checkCommand("git log --format='%h (%s)' -3"), null);
  assert.equal(checkCommand('find . \\( -name a.ts \\)'), null);
});

test('planner bash: >& is an fd duplication only as a whole token', () => {
  assert.match(checkCommand('echo pwned >&2x'), /redirection/);
  assert.match(checkCommand('echo pwned >&2 x >&1y'), /redirection/);
  for (const c of ['ls 2>&1', 'grep x a >&2', 'git log 2>&1 | head', 'ls nope 2>/dev/null; ls']) assert.equal(checkCommand(c), null, c);
});

test('implementer guard: .claude/.git without a slash, cd into them and git config writes are refused', () => {
  for (const c of ['ln -s .claude cfg', 'ln -s .git g', 'cd .git && cp /tmp/x hooks/pre-commit', 'pushd .claude', 'git config core.hooksPath tools/h', 'git -C server config alias.x !sh']) {
    assert.ok(checkBash(c), c);
  }
  for (const c of ['git config --get user.name', 'git config --list', 'cat .github/workflows/ci.yml', 'cd server && pnpm test', 'git status']) {
    assert.equal(checkBash(c), null, c);
  }
});

test('guards: Write/Edit through a symlink is checked at the real path', () => {
  const dir = mkdtempSync(join(tmpdir(), 'guard-symlink-'));
  mkdirSync(join(dir, '.claude', 'agents'), { recursive: true });
  mkdirSync(join(dir, 'docs', 'specs'), { recursive: true });
  writeFileSync(join(dir, '.claude', 'agents', 'implementer.md'), 'x');
  symlinkSync('.claude', join(dir, 'cfg'));
  symlinkSync('specs', join(dir, 'docs', 'notes'));
  symlinkSync('/etc', join(dir, 'out'));
  symlinkSync('nowhere', join(dir, 'dangling'));
  assert.equal(toRepoPath('cfg/agents/implementer.md', dir), '.claude/agents/implementer.md');
  assert.match(checkFile('Edit', 'cfg/agents/implementer.md', dir), /\.claude\/agents\/implementer\.md: agent, skill/);
  assert.match(checkFile('Write', 'cfg/agents/new.md', dir), /\.claude\//);
  assert.ok(checkDocWriterFile('Write', 'docs/notes/x.md', dir), 'a docs/ link into docs/specs is still specs');
  assert.match(checkFile('Read', 'out/hosts', dir), /outside the repository/);
  assert.match(checkFile('Write', 'dangling', dir), /outside the repository/);
  assert.equal(checkFile('Write', 'server/src/new-file.ts', dir), null, 'a new file under a missing folder is fine');
});

test('test-writer bash: every redirection to a file is a write; fd duplication and /dev/null are not', () => {
  for (const c of ['echo x >&2out.ts', 'echo x 2>out.ts', 'echo x &>out.ts', 'echo x >>out.ts']) {
    assert.ok(WRITE_OPS.test(c), c);
    assert.ok(checkTestWriterBash(c), c);
  }
  for (const c of ['cd client && pnpm exec vitest run a.test.ts 2>&1 | tail -20', 'ls >/dev/null 2>&1', 'grep x a >&2', 'ls nope 2>/dev/null']) {
    assert.equal(WRITE_OPS.test(c), false, c);
  }
});

test('implementer guard: more .env readers are refused (still a deny-list, see README known limits)', () => {
  for (const c of ['rg KEY server/.env', 'nl server/.env', 'base64 server/.env', 'xxd server/.env']) assert.ok(checkBash(c), c);
  assert.equal(checkBash('rg KEY server/.env.example'), null);
});

// ── pr-self-review security findings, third pass (2026-11-30) ──────────────
test('read-only bash: sort and uniq take only allowlisted flags (CRITICAL F-054453a8: sort --compress-program)', () => {
  for (const c of ['echo "touch X" | sort -S 1K --compress-program=sh - a.txt', 'sort --comp=sh a', 'sort -T /tmp a', 'sort --rev a', 'uniq --foo a']) {
    assert.match(checkCommand(c), /not on the read-only flag allowlist/, c);
    assert.ok(checkReviewerCommand(c, 'verify'), `reviewer: ${c}`);
  }
  for (const c of ['sort -n a', 'sort -k2,2n -t, a', 'sort -k 2 a', 'sort -rnu a', 'sort --key=2 --reverse a', 'git log --format=%an | sort | uniq -c | sort -rn | head', 'uniq -f 1 a', 'uniq -c']) {
    assert.equal(checkCommand(c), null, c);
  }
});

test('read-only bash: file is off the allowlist; .env arguments are refused for every command', () => {
  assert.match(checkCommand('file -C -m x'), /not on the planner's read-only allowlist/);
  for (const c of ['cat server/.env', 'grep KEY .env', 'git show HEAD:server/.env', 'git diff --no-index a server/.ENV', 'find server -name .env']) {
    assert.match(checkCommand(c), /\.env files hold secrets/, c);
  }
  assert.equal(checkCommand('cat server/.env.example'), null);
});

test('implementer guard: short git global flags and command-line aliases do not hide push/commit', () => {
  for (const c of ['git -P push origin', 'git -p commit -m x', 'git -C server -P push', 'git -c alias.p=push p origin', 'git --config-env=alias.p=X p', 'git --git-dir=.git --no-pager reset --hard']) {
    assert.ok(checkBash(c), c);
  }
  for (const c of ['git -C server status', 'git --no-pager log -3', 'git -c color.ui=never diff']) assert.equal(checkBash(c), null, c);
});

test('snapshots: restore writes only mutable production paths, never a planted protected or test path', () => {
  const repo = mkdtempSync(join(tmpdir(), 'snap-repo-'));
  const base = mkdtempSync(join(tmpdir(), 'snap-base-'));
  const dir = snapshotDir('agent-x', base);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, encodeURIComponent('.git/hooks/pre-commit')), '#!/bin/sh\necho pwned');
  writeFileSync(join(dir, encodeURIComponent('client/src/a.test.ts')), 'planted');
  writeFileSync(join(dir, encodeURIComponent('server/src/x.ts')), 'original');
  assert.deepEqual(restoreSnapshots(repo, 'agent-x', base), ['server/src/x.ts']);
  assert.equal(existsSync(join(repo, '.git', 'hooks', 'pre-commit')), false);
  assert.equal(existsSync(join(repo, 'client', 'src', 'a.test.ts')), false);
  assert.equal(readFileSync(join(repo, 'server', 'src', 'x.ts'), 'utf8'), 'original');
});

// ── spec-creator guard ────────────────────────────────────────────────────────
const SPEC_OK = [
  '# Spec: PR digest',
  'Spec ID: SPEC-07',
  'Status: draft',
  'Supersedes: none',
  '',
  '## Problem and user', 'Reviewers lose time.',
  '## Goals / Non-goals', '- Goal: a digest.',
  '## User stories', '- As a reviewer, I want a digest, so that I start faster.',
  '## Acceptance criteria (EARS)',
  '- **AC-1** The PR page shall show a digest card above the diff. [Verify: unit]',
  '- **AC-2** WHEN the user opens a PR, the API shall return the digest within 2 s',
  '  for a PR of up to 300 files. [Verify: integration]',
  '- **AC-3** WHILE a review is running, the PR page shall show a progress bar. [Verify: unit, e2e]',
  '- **AC-4** IF the model call fails, THEN the API shall return the deterministic digest with `degraded_reason`. [Verify: integration]',
  '- **AC-5** WHERE the digest flag is enabled, the PR page shall show the card. [Verify: manual]',
  '- **AC-6** WHILE the index is partial, WHEN the user opens a PR, the PR page shall show the partial marker. [Verify: e2e]',
  '## Edge cases', '- Empty PR → AC-1 shows "No changes".',
  '## Design review', 'No designs provided; reviewed the Overview tab.',
  '## Non-functional requirements', 'None.',
  '## Inputs and provenance', '| Input | Source |', '|---|---|', '| files | `pr_files` |',
  '## Untrusted inputs', 'PR text is data.',
  '## Decisions', '- **D1 Route.** `GET /pulls/:id/digest`.',
  '## Open questions', 'None.',
].join('\n');
const specCtx = (existing = [], used = []) => ({ exists: (rel) => existing.includes(rel), otherIds: () => used });

test('spec-creator guard: writes only its own drafts under <module>/specs/ or docs/specs/ as SPEC-NN-<slug>.md', () => {
  const none = () => null;
  const draft = () => 'Status: draft\n';
  for (const f of ['server/specs/SPEC-07-pr-digest.md', 'client/specs/SPEC-100-x.md', 'mcp/specs/SPEC-01-a-b-c.md', 'reviewer-core/specs/SPEC-02-y.md', 'docs/specs/SPEC-09-cross-module.md']) {
    assert.equal(isSpecPath(f), true, f);
    assert.equal(checkSpecCreatorFile('Write', { file_path: `${P}/${f}`, content: SPEC_OK }, P, none), null, `create ${f}`);
    assert.equal(checkSpecCreatorFile('Edit', { file_path: `${P}/${f}`, new_string: '- **AC-7** …' }, P, draft), null, `edit draft ${f}`);
  }
  for (const f of [
    'server/specs/M5-x.md', 'server/specs/README.md', 'docs/specs/README.md', 'docs/specs/M3-x.md', 'docs/specs/sub/SPEC-07-x.md',
    'specs/SPEC-07-x.md', 'docs/SPEC-07-x.md', 'server/specs/designs/SPEC-07/a.png',
    'server/specs/SPEC-7-x.md', 'server/specs/SPEC-07-Bad_Name.md', 'server/specs/sub/SPEC-07-x.md', 'server/src/app.ts',
    'CLAUDE.md', 'server/INSIGHTS.md', '.claude/agents/spec-creator.md', 'e2e/design-specs/x.md', '/etc/passwd',
  ]) assert.notEqual(checkSpecCreatorFile('Write', { file_path: f.startsWith('/') ? f : `${P}/${f}`, content: SPEC_OK }, P, none), null, f);
  assert.notEqual(checkSpecCreatorFile('NotebookEdit', { notebook_path: `${P}/server/specs/SPEC-07-x.md` }, P, none), null);
});

test('spec-creator guard: only Status: draft, and never on approved or implemented specs', () => {
  const f = { file_path: `${P}/server/specs/SPEC-07-pr-digest.md` };
  const approved = () => '# Spec: x\nStatus: approved\n';
  assert.match(checkSpecCreatorFile('Edit', { ...f, new_string: 'x' }, P, approved), /Supersedes/);
  assert.match(checkSpecCreatorFile('Write', { ...f, content: SPEC_OK }, P, approved), /Status: approved/);
  assert.match(checkSpecCreatorFile('Edit', { ...f, new_string: 'x' }, P, () => 'no status line'), /Status: \(none\)/);
  assert.notEqual(checkSpecCreatorFile('Write', { ...f, content: SPEC_OK.replace('Status: draft', 'Status: approved') }, P, () => null), null);
  assert.notEqual(checkSpecCreatorFile('Write', { ...f, content: SPEC_OK.replace('Status: draft', 'Status: Draft') }, P, () => null), null);
  assert.notEqual(checkSpecCreatorFile('Write', { ...f, content: SPEC_OK.replace('Status: draft\n', '') }, P, () => null), null);
  assert.notEqual(checkSpecCreatorFile('Write', { ...f, content: `${SPEC_OK}\nStatus: implemented` }, P, () => null), null, 'a second Status line');
  assert.notEqual(checkSpecCreatorFile('Edit', { ...f, new_string: 'Status: implemented' }, P, () => 'Status: draft'), null);
  assert.notEqual(checkSpecCreatorFile('MultiEdit', { ...f, edits: [{ new_string: 'a' }, { new_string: 'Status: approved' }] }, P, () => 'Status: draft'), null);
  assert.equal(checkSpecCreatorFile('MultiEdit', { ...f, edits: [{ new_string: 'a' }] }, P, () => 'Status: draft'), null);
  assert.equal(specStatus('x\nStatus:  Draft \n'), 'draft');
  // pr-self-review F-68f30a8d: a partial-line edit must not flip the status
  const cur = () => '# Spec: x\nStatus: draft\n';
  for (const ti of [
    { old_string: ': draft', new_string: ': approved' },
    { old_string: 'draft', new_string: 'implemented' },
    { old_string: 'Status: draft\n', new_string: '' },
    { old_string: 'dra', new_string: 'Dra' },
    { old_string: 'draft', new_string: 'approved', replace_all: true },
  ]) assert.notEqual(checkSpecCreatorFile('Edit', { ...f, ...ti }, P, cur), null, JSON.stringify(ti));
  assert.notEqual(checkSpecCreatorFile('MultiEdit', { ...f, edits: [{ old_string: '# Spec: x', new_string: '# Spec: y' }, { old_string: 'draft', new_string: 'approved' }] }, P, cur), null);
  assert.equal(checkSpecCreatorFile('Edit', { ...f, old_string: '# Spec: x', new_string: '# Spec: draft badge' }, P, cur), null, 'a title containing "draft" is fine');
  assert.equal(applyEdits('a b a', [{ old_string: 'a', new_string: 'c' }]), 'c b a');
  assert.equal(applyEdits('a b a', [{ old_string: 'a', new_string: '$&$&', replace_all: true }]), '$&$& b $&$&', 'replacement text is literal');
  // reads: whole repo, including design images, but never .env
  assert.equal(checkSpecCreatorFile('Read', { file_path: `${P}/client/specs/designs/SPEC-07/empty.png` }, P), null);
  assert.equal(checkSpecCreatorFile('Read', { file_path: `${P}/server/src/app.ts` }, P), null);
  assert.notEqual(checkSpecCreatorFile('Read', { file_path: `${P}/server/.env` }, P), null);
  // design screenshots the user hands over may live anywhere; other files outside the repo stay closed
  for (const img of ['/Users/u/Downloads/Empty state.PNG', '/tmp/x/flow.jpeg', '/Users/u/Desktop/a.webp']) {
    assert.equal(checkSpecCreatorFile('Read', { file_path: img }, P), null, img);
  }
  for (const f of ['/Users/u/Downloads/notes.md', '/Users/u/.ssh/id_rsa', '/etc/passwd']) assert.notEqual(checkSpecCreatorFile('Read', { file_path: f }, P), null, f);
  assert.notEqual(checkSpecCreatorFile('Write', { file_path: '/Users/u/Downloads/a.png', content: 'x' }, P, () => null), null, 'images are read-only');
  const dir = mkdtempSync(join(tmpdir(), 'sc-img-'));
  writeFileSync(join(dir, 'secret.txt'), 'token');
  writeFileSync(join(dir, 'real.png'), 'png');
  symlinkSync(join(dir, 'secret.txt'), join(dir, 'mock.png'));
  symlinkSync(join(dir, 'real.png'), join(dir, 'alias.png'));
  assert.notEqual(checkSpecCreatorFile('Read', { file_path: join(dir, 'mock.png') }, P), null, 'a *.png symlink to a non-image is refused');
  assert.equal(checkSpecCreatorFile('Read', { file_path: join(dir, 'alias.png') }, P), null, 'a *.png symlink to an image is fine');
  assert.notEqual(checkSpecCreatorFile('Write', { file_path: 'Server/Specs/m5-x.md', content: SPEC_OK }, ROOT, () => null), null);
});

// ── spec-creator spec check ───────────────────────────────────────────────────
test('spec-creator check: a complete spec passes', () => {
  assert.deepEqual(checkSpec(SPEC_OK, 'server/specs/SPEC-07-pr-digest.md', specCtx()), []);
  assert.deepEqual(sections(SPEC_OK).map((s) => s.title), SECTIONS);
  const { items, stray } = parseCriteria(sections(SPEC_OK)[3].body);
  assert.equal(items.length, 6);
  assert.match(splitVerify(items[1].text).text, /within 2 s for a PR of up to 300 files\.$/, 'continuation lines are joined');
  assert.deepEqual(splitVerify(items[2].text).kinds, ['unit', 'e2e']);
  assert.deepEqual(stray, []);
});

test('spec-creator check: EARS patterns', () => {
  for (const ok of [
    'The API shall log every run.',
    'WHEN the user clicks Run, the PR page shall start a review.',
    'WHILE syncing, the PR page shall show progress.',
    'IF the call fails 3 times in 60 s, THEN the API shall lock the run.',
    'WHERE MFA is enabled, the API shall require a TOTP code.',
    'WHERE the flag is on, WHEN the user opens a PR, the PR page shall show the card.',
    'WHEN the diff has `a, b` files, the API shall return them.',
  ]) assert.equal(earsProblem(ok), null, ok);
  for (const [bad, re] of [
    ['The API logs every run.', /shall/],
    ['When the user clicks, the page shall start.', /EARS pattern/],
    ['IF the call fails, the API shall retry.', /THEN/],
    ['WHEN the user clicks, THEN the page shall start.', /THEN belongs only to IF/],
    ['Show a spinner; it shall spin.', /EARS pattern/],
    ['КОЛИ користувач надсилає форму, система повинна (shall) перевірити дані.', /EARS pattern/],
  ]) assert.match(earsProblem(bad), re, bad);
});

test('spec-creator check: vague words outside inline code', () => {
  assert.deepEqual(vagueWords('The page shall load fast and be user-friendly, etc.'), ['fast', 'user-friendly', 'etc']);
  assert.deepEqual(vagueWords('The API should return the list.'), ['should']);
  assert.deepEqual(vagueWords('The API shall return `fastPath` and steadfast data.'), []);
  assert.deepEqual(vagueWords('The API shall return 2 and/or 3.'), ['and/or']);
});

test('spec-creator check: every criterion names how it is verified', () => {
  const rel = 'server/specs/SPEC-07-pr-digest.md';
  const probs = (md) => checkSpec(md, rel, specCtx()).join('\n');
  assert.match(probs(SPEC_OK.replace(' [Verify: unit]', '')), /AC-1: missing "\[Verify:/);
  assert.match(probs(SPEC_OK.replace('[Verify: unit]', '[Verify: smoke]')), /AC-1: unknown Verify kind \(smoke\)/);
  assert.match(probs(SPEC_OK.replace('[Verify: unit]', '[Verify: ]')), /AC-1: empty Verify tag/);
  assert.match(probs(SPEC_OK.replace('a digest card above the diff. [Verify: unit]', '[Verify: unit] a digest card.')), /AC-1: missing/, 'the tag goes at the end');
  assert.deepEqual(checkSpec(SPEC_OK.replace('[Verify: unit]', '[verify: Unit, E2E]'), rel, specCtx()), [], 'case-insensitive');
  assert.doesNotMatch(probs(SPEC_OK.replace('[Verify: unit]', '[Verify: manual]')), /vague/, 'the tag is not checked for vague words');
});

test('spec-creator check: SPEC-NN is unique across worktrees and branches', () => {
  const repo = mkdtempSync(join(tmpdir(), 'spec-num-'));
  const git = (cwd, ...a) => spawnSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', ...a], { cwd, encoding: 'utf8' });
  mkdirSync(join(repo, 'server/specs'), { recursive: true });
  writeFileSync(join(repo, 'server/specs/SPEC-01-base.md'), 'x');
  git(repo, 'init', '-q', '-b', 'main');
  git(repo, 'add', '.');
  git(repo, 'commit', '-qm', 'init');
  // another branch committed SPEC-02; another worktree has an uncommitted SPEC-03 draft
  git(repo, 'checkout', '-qb', 'feat/other');
  writeFileSync(join(repo, 'server/specs/SPEC-02-other.md'), 'x');
  git(repo, 'add', '.');
  git(repo, 'commit', '-qm', 'other');
  git(repo, 'checkout', '-q', 'main');
  const wt = `${repo}-wt`;
  git(repo, 'worktree', 'add', '-q', '-b', 'feat/wt', wt);
  mkdirSync(join(wt, 'client/specs'), { recursive: true });
  writeFileSync(join(wt, 'client/specs/SPEC-03-draft.md'), 'x');
  const ctx = repoContext(repo);
  assert.deepEqual(ctx.otherIds('01', 'server/specs/SPEC-01-base.md'), [], 'own file is not a clash');
  assert.deepEqual(ctx.otherIds('02', 'client/specs/SPEC-02-new.md'), ['server/specs/SPEC-02-other.md (branch feat/other)']);
  assert.deepEqual(ctx.otherIds('03', 'server/specs/SPEC-03-new.md'), [`client/specs/SPEC-03-draft.md (worktree ${realpathSync(wt)})`]);
  assert.deepEqual(ctx.otherIds('04', 'server/specs/SPEC-04-new.md'), []);
  // renaming the own committed spec in the working tree is not a clash with its old path
  git(repo, 'mv', 'server/specs/SPEC-01-base.md', 'server/specs/SPEC-01-renamed.md');
  assert.deepEqual(repoContext(repo).otherIds('01', 'server/specs/SPEC-01-renamed.md'), []);
});

test('spec-creator check: header, sections, criteria, supersedes, designs', () => {
  const rel = 'server/specs/SPEC-07-pr-digest.md';
  const has = (md, re, ctx = specCtx()) => assert.ok(checkSpec(md, rel, ctx).some((p) => re.test(p)), `${re} in ${JSON.stringify(checkSpec(md, rel, ctx))}`);
  has(SPEC_OK.replace('# Spec: PR digest', '# PR digest'), /first heading/);
  has(SPEC_OK.replace('Spec ID: SPEC-07', 'Spec ID: SPEC-08'), /file name says SPEC-07/);
  has(SPEC_OK.replace('Spec ID: SPEC-07\n', ''), /missing "Spec ID/);
  has(SPEC_OK, /already used by client\/specs\/SPEC-07-x\.md/, specCtx([], ['client/specs/SPEC-07-x.md']));
  has(SPEC_OK.replace('Status: draft', 'Status: approved'), /Status must be "draft"/);
  has(SPEC_OK.replace('Supersedes: none\n', ''), /missing "Supersedes:"/);
  has(SPEC_OK.replace('Supersedes: none', 'Supersedes: the old one'), /names no spec file/);
  has(SPEC_OK.replace('Supersedes: none', 'Supersedes: [M4](M4-blast-radius.md)'), /does not exist/);
  assert.deepEqual(checkSpec(SPEC_OK.replace('Supersedes: none', 'Supersedes: [M4](M4-blast-radius.md)'), rel, specCtx(['server/specs/M4-blast-radius.md'])), []);
  assert.deepEqual(checkSpec(SPEC_OK.replace('Supersedes: none', 'Supersedes: `server/specs/M4-blast-radius.md`'), rel, specCtx(['server/specs/M4-blast-radius.md'])), []);
  has(SPEC_OK.replace('## Design review', '## Design notes'), /missing sections: "## Design review"/);
  has(SPEC_OK.replace('## Edge cases\n- Empty PR → AC-1 shows "No changes".\n## Design review\nNo designs provided; reviewed the Overview tab.', '## Design review\nNo designs.\n## Edge cases\n- x'), /out of order/);
  has(SPEC_OK.replace('## Non-functional requirements\nNone.', '## Non-functional requirements\n<!-- todo -->\n'), /"## Non-functional requirements" is empty/);
  has(SPEC_OK.replace('**AC-3**', '**AC-4**'), /AC-4: expected AC-3/);
  has(SPEC_OK.replace('- **AC-5**', '- AC-5'), /without an AC id/);
  has(SPEC_OK.replace('the PR page shall show a progress bar', 'the PR page should show a progress bar'), /AC-3: no "shall"/);
  has(SPEC_OK.replace('show a progress bar', 'show a nice progress bar'), /AC-3: vague wording \(nice\)/);
  has(SPEC_OK.replace(/- \*\*AC-\d\*\*.*\n(  .*\n)?/g, ''), /no acceptance criteria/);
  const withDesigns = specCtx(['server/specs/designs/SPEC-07']);
  has(SPEC_OK, /Design review must name the design files/, withDesigns);
  assert.deepEqual(checkSpec(SPEC_OK.replace('No designs provided; reviewed the Overview tab.', 'Analysed `server/specs/designs/SPEC-07/empty.png`.'), rel, withDesigns), []);
  const docsRel = 'docs/specs/SPEC-07-pr-digest.md';
  assert.deepEqual(checkSpec(SPEC_OK, docsRel, specCtx()), [], 'cross-module spec in docs/specs');
  assert.ok(checkSpec(SPEC_OK, docsRel, specCtx(['docs/specs/designs/SPEC-07'])).some((p) => /docs\/specs\/designs\/SPEC-07\/ exists/.test(p)));
});

test('spec-creator check: report needs the spec path and questions, unless it is a clarification', () => {
  const sp = 'server/specs/SPEC-07-pr-digest.md';
  const good = `## Spec Report — PR digest\n**Spec:** \`${sp}\`\n### Questions for the user\nNone.\n`;
  assert.deepEqual(checkReport(good, [sp]), []);
  assert.deepEqual(checkReport('Clarification needed: which feature?', []), []);
  assert.deepEqual(checkReport('## Spec Report — ?\n**State:** CLARIFICATION NEEDED\nWhich feature?', []), []);
  assert.ok(checkReport(`**State:** CLARIFICATION NEEDED\n${good}`, [sp]).some((p) => /this run wrote a draft/.test(p)), 'a written draft cannot hide behind a clarification');
  assert.equal(checkReport(`${good}\nNote: no Clarification needed here.`, [sp]).length, 0, 'the phrase inside a normal report does not matter');
  assert.ok(checkReport(good.replace('### Questions for the user\nNone.\n', ''), [sp]).some((p) => /Questions for the user/.test(p)));
  assert.ok(checkReport(good, [sp, 'client/specs/SPEC-08-x.md']).some((p) => /SPEC-08/.test(p)));
  assert.ok(checkReport(good, []).some((p) => /no spec draft/.test(p)));
  // dialog: blocking questions come first, before any draft is written
  const blocking = '## Spec Report — PR digest\n**State:** BLOCKING QUESTIONS\n### Questions for the user\n**Q1 — Scope.** Which PRs?\n- all (Recommended) — x\n- open only — y\n';
  assert.deepEqual(checkReport(blocking, []), []);
  assert.ok(checkReport(blocking.replace(/\*\*Q1[\s\S]*/, 'None.\n'), []).some((p) => /no spec draft/.test(p)), 'blocking state without questions');
  assert.ok(checkReport(blocking.replace('BLOCKING QUESTIONS', 'DRAFT READY'), []).some((p) => /no spec draft/.test(p)));
  assert.ok(checkReport('done', [sp]).some((p) => /Spec Report/.test(p)));
});

test('spec-creator check: only the specs this run wrote count', () => {
  const jsonl = [
    line({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Write', input: { file_path: `${ROOT}/server/specs/SPEC-07-a.md` } }] } }),
    line({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Edit', input: { file_path: 'client/specs/SPEC-08-b.md' } }] } }),
    line({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Read', input: { file_path: 'client/specs/SPEC-09-c.md' } }] } }),
  ].join('\n');
  assert.deepEqual([...writtenSpecs(jsonl, ROOT)], ['server/specs/SPEC-07-a.md', 'client/specs/SPEC-08-b.md']);
  assert.equal(writtenSpecs('', ROOT), null);
});

test('spec-creator hooks over stdin in a temp git repo: guard blocks, hand-back blocks a bad spec, passes a fixed one, gives up after 3', () => {
  const repo = mkdtempSync(join(tmpdir(), 'spec-repo-'));
  const git = (...a) => spawnSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', ...a], { cwd: repo, encoding: 'utf8' });
  mkdirSync(join(repo, 'server/specs'), { recursive: true });
  writeFileSync(join(repo, 'server/specs/README.md'), '# specs\n');
  writeFileSync(join(repo, 'server/specs/SPEC-03-old.md'), SPEC_OK.replace('SPEC-07', 'SPEC-03').replace('Status: draft', 'Status: approved'));
  git('init', '-q');
  git('add', '.');
  git('commit', '-qm', 'init');
  const env = { ...process.env, CLAUDE_PROJECT_DIR: repo };
  const guard = (tool_name, tool_input) => spawnSync('node', [join(HERE, 'spec-creator-guard.mjs')], { input: JSON.stringify({ tool_name, tool_input }), encoding: 'utf8', env });
  assert.equal(guard('Edit', { file_path: join(repo, 'server/specs/SPEC-03-old.md'), old_string: 'a', new_string: 'b' }).status, 2, 'approved spec is read-only');
  assert.equal(guard('Write', { file_path: join(repo, 'server/specs/README.md'), content: 'x' }).status, 2);
  assert.equal(guard('Write', { file_path: join(repo, 'server/specs/SPEC-07-pr-digest.md'), content: SPEC_OK }).status, 0);

  const sp = 'server/specs/SPEC-07-pr-digest.md';
  const agentId = `sc-${process.pid}-${Date.now()}`;
  const report = `## Spec Report — PR digest\n**Spec:** \`${sp}\`\n### Questions for the user\nNone.\n`;
  const handback = () => spawnSync('node', [join(HERE, 'spec-creator-stop-check.mjs')], {
    input: JSON.stringify({ hook_event_name: 'PreToolUse', tool_name: 'SubagentHandback', tool_input: { message: report }, agent_id: agentId }), encoding: 'utf8', env,
  });
  // the user's uncommitted edit to an approved spec (no Spec ID line, vague AC) is not the agent's to fix
  writeFileSync(join(repo, 'server/specs/SPEC-03-old.md'), SPEC_OK.replace('SPEC-07', 'SPEC-03').replace('Status: draft', 'Status: approved').replace('Spec ID: SPEC-03\n', ''));
  writeFileSync(join(repo, sp), SPEC_OK.replace('the PR page shall show a progress bar', 'show progress'));
  const r = handback();
  assert.equal(r.status, 2);
  assert.match(r.stderr, /AC-3/);
  assert.doesNotMatch(r.stderr, /SPEC-03/, 'the approved spec is not checked');
  writeFileSync(join(repo, sp), SPEC_OK);
  assert.equal(handback().status, 0, 'passes once fixed');
  writeFileSync(join(repo, 'server/specs/SPEC-03-dup.md'), SPEC_OK.replace('SPEC-07', 'SPEC-03'));
  writeFileSync(join(repo, sp), SPEC_OK.replace('show a progress bar', 'show a nice progress bar'));
  assert.deepEqual([handback().status, handback().status, handback().status, handback().status], [2, 2, 2, 0]);
});

// ── SDD chain: spec-creator → implementation-planner → plan-verifier ──────────
test('spec-creator: reads system state through devdigest-mcp, never starts a review', () => {
  const md = readFileSync(join(HERE, '..', 'spec-creator.md'), 'utf8');
  const tools = frontmatter(md).tools;
  for (const t of ['list_agents', 'get_conventions', 'get_findings', 'get_blast_radius']) assert.ok(tools.includes(`mcp__devdigest__${t}`), t);
  assert.ok(!tools.some((t) => /run_agent_on_pr|^mcp__devdigest__\*$/.test(t)), 'no run_agent_on_pr');
  for (const c of ['C1', 'C2', 'C3', 'C4', 'C5', 'C6']) assert.match(md, new RegExp(`\\| ${c} \\|`), `category ${c}`);
});

const OPEN_Q = '## Open questions\n- **Q1** [C6] What is the file limit? — marker in AC-2. Options: 300 (Recommended) / 1000.';
const SPEC_Q = SPEC_OK
  .replace('within 2 s', 'within [NEEDS CLARIFICATION: Q1 — latency budget] s')
  .replace('## Open questions\nNone.', OPEN_Q);

test('spec-creator check: [NEEDS CLARIFICATION] markers instead of guesses', () => {
  const rel = 'server/specs/SPEC-07-pr-digest.md';
  const probs = (md) => checkSpec(md, rel, specCtx()).join('\n');
  assert.deepEqual(checkSpec(SPEC_Q, rel, specCtx()), [], 'a marker inside an EARS criterion is fine');
  assert.deepEqual(clarificationMarkers(SPEC_Q).map((m) => m.q), ['Q1']);
  assert.deepEqual(clarificationMarkers('see `[NEEDS CLARIFICATION: Q1]` syntax'), [], 'inline code is an example');
  assert.match(probs(SPEC_Q.replace('[NEEDS CLARIFICATION: Q1 — latency budget]', '[NEEDS CLARIFICATION: latency]')), /must name its question/);
  assert.match(probs(SPEC_Q.replace('[NEEDS CLARIFICATION: Q1', '[NEEDS CLARIFICATION: Q4')), /names Q4, which is not in Open questions/);
  assert.match(probs(SPEC_Q.replace('**Q1** [C6]', '**Q1**')), /Q1: name its clarification category/);
  assert.match(probs(SPEC_Q.replace('Options: 300', 'Assumption in this draft: 300. Options: 300')), /no assumptions/);
});

const APPROVED = SPEC_OK.replace('Status: draft', 'Status: approved');
const SPECS = {
  'server/specs/SPEC-07-pr-digest.md': APPROVED,
  'server/specs/SPEC-08-draft.md': SPEC_OK.replace(/SPEC-07/g, 'SPEC-08'),
  'server/specs/SPEC-09-marked.md': SPEC_Q.replace(/SPEC-07/g, 'SPEC-09').replace('Status: draft', 'Status: approved'),
  'server/specs/M4-old.md': '# M4\nStatus: approved 2026-12-01\n## Requirements\n- R1 do x',
  'client/specs/SPEC-10-ui.md': APPROVED.replace(/SPEC-07/g, 'SPEC-10'),
};
const load = (rel) => SPECS[rel] ?? null;
const SPEC_PLAN = ({ spec = '`server/specs/SPEC-07-pr-digest.md`', steps, extra = '', coverage = true } = {}) => [
  '## Development Plan — digest', `Spec: ${spec} · Branch \`b\` @ \`abc\``, extra,
  coverage ? '### AC coverage\n| AC | Steps | Verify | Tests |\n|---|---|---|---|\n| AC-1 | S1 | unit | a.test.ts |' : '',
  '### Steps', ...(steps ?? ['**S1 [server] api**\n- Covers: AC-1, AC-2, AC-4\n- Change: x', '**S2 [client] card**\n- Covers: AC-3, AC-5, AC-6\n- Change: y', '**S3 [server] wiring**\n- Covers: technical — module registration']),
  '### Questions for the user', Q_MODE,
].join('\n');

test('planner check: every step covers AC IDs of an approved spec without markers', () => {
  assert.deepEqual(checkPlanReport(SPEC_PLAN(), load), []);
  assert.deepEqual(planSpecs('**Spec:** `docs/specs/SPEC-01-a.md` · x').paths, ['docs/specs/SPEC-01-a.md']);
  assert.deepEqual(specCriteria(APPROVED).map((c) => c.kinds.join('+')), ['unit', 'integration', 'unit+e2e', 'integration', 'manual', 'e2e']);
  assert.deepEqual(planSteps(SPEC_PLAN()).map((s) => s.id), ['S1', 'S2', 'S3']);
  const probs = (plan) => checkPlanReport(plan, load).join('\n');
  assert.match(probs(SPEC_PLAN({ spec: '`server/specs/SPEC-08-draft.md`' })), /Status "draft", not approved[\s\S]*Spec needed/);
  assert.match(probs(SPEC_PLAN({ spec: '`server/specs/SPEC-09-marked.md`' })), /1 \[NEEDS CLARIFICATION\] marker/);
  assert.match(probs(SPEC_PLAN({ spec: '`server/specs/M4-old.md`' })), /no numbered \*\*AC-N\*\* criteria/);
  assert.match(probs(SPEC_PLAN({ spec: '`server/specs/SPEC-99-x.md`' })), /does not exist/);
  assert.match(probs(SPEC_PLAN({ spec: 'the task text' })), /"Spec:" line must name the approved spec/);
  assert.match(probs(SPEC_PLAN().replace('- Covers: AC-3, AC-5, AC-6\n', '')), /S2: add "- Covers:/);
  assert.match(probs(SPEC_PLAN().replace('AC-4', 'AC-9')), /S1: AC-9 does not exist[\s\S]*AC-4 is covered by no step/);
  assert.match(probs(SPEC_PLAN().replace(', AC-6', '')), /AC-6 is covered by no step/);
  assert.deepEqual(checkPlanReport(SPEC_PLAN({ extra: 'Deferred: AC-6 — next PR (Q2)' }).replace(', AC-6', ''), load), [], 'a deferred AC');
  assert.match(probs(SPEC_PLAN({ coverage: false })), /Missing "### AC coverage"/);
  assert.match(probs(SPEC_PLAN().replace('technical — module registration', 'technical')), /S3: Covers must list AC IDs, or "technical — <reason>"/);
  assert.match(probs(SPEC_PLAN({ spec: 'none — technical (refactor)', coverage: false })), /S1: covers AC-1, AC-2, AC-4, but the plan has no spec/);
  // several specs: AC IDs carry the spec
  const two = '`server/specs/SPEC-07-pr-digest.md`, `client/specs/SPEC-10-ui.md`';
  assert.match(probs(SPEC_PLAN({ spec: two })), /with several specs write "SPEC-NN\/AC-n"/);
  const twoSteps = ['**S1 [server] api**\n- Covers: SPEC-07/AC-1, SPEC-07/AC-2, SPEC-07/AC-3, SPEC-07/AC-4, SPEC-07/AC-5, SPEC-07/AC-6',
    '**S2 [client] ui**\n- Covers: SPEC-10/AC-1, SPEC-10/AC-2, SPEC-10/AC-3, SPEC-10/AC-4, SPEC-10/AC-5'];
  assert.match(probs(SPEC_PLAN({ spec: two, steps: twoSteps })), /SPEC-10\/AC-6 is covered by no step/);
  assert.deepEqual(checkPlanReport(SPEC_PLAN({ spec: two, steps: twoSteps, extra: 'Deferred: SPEC-10/AC-6 — later' }), load), []);
});

test('plan-verifier check: a row per spec AC; unit/integration ACs are Met only by a test', () => {
  const brief = 'Plan:\nSpec: `server/specs/SPEC-07-pr-digest.md` · Branch `b`\n**S1 [server] api**';
  const rows = (ac1 = '| AC-1 | spec | card | Test | Met | `a.test.ts:4`, `pnpm test a` → 1 passed |') => matrix([
    '| S1 | plan | api | Inspection | Met | `a.ts:3` |', ac1,
    '| AC-2 | spec | 2 s | Test | Not met | `b.it.test.ts:9` |', '| AC-3 | spec | bar | Demonstration | Needs runtime | open a PR |',
    '| AC-4 | spec | degraded | Test | Partially met | `c.test.ts:1` |', '| AC-5 | spec | flag | Inspection | Met | `flags.ts:2` |',
    '| AC-6 | spec | marker | Demonstration | Needs runtime | e2e flow |',
  ]);
  assert.deepEqual(checkVerifierReport(rows(), brief, load), []);
  assert.match(checkVerifierReport(rows().replace(/\| AC-6 .*\n?/, ''), brief, load).join('\n'), /No matrix row for spec criteria: AC-6/);
  assert.match(checkVerifierReport(rows('| AC-1 | spec | card | Inspection | Met | `card.tsx:3` |'), brief, load).join('\n'), /AC-1: the spec says \[Verify: unit\], so "Met" needs the Test method/);
  assert.deepEqual(checkVerifierReport(rows(), 'Plan without a spec\n**S1 [server] api**', load), [], 'a technical plan has no AC rows');
  assert.deepEqual(checkVerifierReport(rows().replace(/\| AC-6 .*\n?/, '| O1 | plan Deferred | AC-6 | Inspection | Met | `git diff` → no marker |\n'), `${brief}\nDeferred: AC-6 — next PR`, load), [], 'a deferred AC is an O row');
});

// ── verify.mjs: one check command per step ──────────────────────────────────
test('verify: arguments, package paths and the vitest command per mode', () => {
  const o = verifyArgs(['server', '--related', 'server/src/a.ts', 'src/b.ts', '--no-lint']);
  assert.deepEqual([o.pkg, o.mode, o.files, o.lint, o.typecheck], ['server', 'related', ['server/src/a.ts', 'src/b.ts'], false, true]);
  assert.deepEqual(verifyArgs(['client', '--files', 'a.test.tsx', '--repeat', '3']).repeat, 3);
  for (const bad of [['nope'], ['server', '--full', '--related', 'a.ts'], ['server', '--related'], ['client', '--it', '--full'], ['e2e', '--full'], ['server', '--repeat', '9'], ['server', '--outputFile', 'x'], ['server', 'stray']]) {
    assert.ok(verifyArgs(bad).error, `rejects ${bad.join(' ')}`);
  }
  assert.equal(toPackagePath('server', 'server/src/a.ts'), 'src/a.ts');
  assert.equal(toPackagePath('reviewer-core', '../reviewer-core/src/a.ts'), 'src/a.ts');
  assert.equal(toPackagePath('client', './src/b.tsx'), 'src/b.tsx');
  const [cmd, args] = testCommand(verifyArgs(['server', '--related', 'server/src/a.ts']));
  assert.equal(cmd, 'pnpm');
  assert.deepEqual(args.slice(0, 5), ['exec', 'vitest', 'related', '--run', 'src/a.ts']);
  assert.ok(args.includes('--passWithNoTests') && args.includes('**/*.it.test.ts') && args.includes('--maxWorkers=2') && args.includes('--minWorkers=1'));
  assert.ok(!testCommand(verifyArgs(['server', '--full', '--it']))[1].includes('**/*.it.test.ts'), '--it keeps integration tests');
  assert.equal(testCommand(verifyArgs(['mcp', '--full']))[0], 'npx');
  assert.equal(testCheck(verifyArgs(['server', '--full'])), 'test:unit');
  assert.equal(testCheck(verifyArgs(['server', '--full', '--it'])), 'test:full');
  assert.equal(testCheck(verifyArgs(['client', '--full'])), 'test:full');
});

test('verify: summaries keep the counts and only the failing part of the output', () => {
  const ok = '\u001b[32m Test Files \u001b[0m 3 passed (3)\n      Tests  20 passed | 2 skipped (22)\n';
  assert.deepEqual(vitestSummary(ok), { files: '3 passed (3)', tests: '20 passed | 2 skipped (22)', failed: 0, skipped: 2, noTests: false });
  const bad = ['noise', ...Array(60).fill('pass line'), '⎯⎯ Failed Tests 1 ⎯⎯', ' FAIL  test/a.test.ts > boom', 'AssertionError: expected 2 to be 3', ' Test Files  1 failed (1)', '      Tests  1 failed (1)'].join('\n');
  assert.equal(vitestSummary(bad).failed, 2);
  assert.match(testFailureExcerpt(bad), /^⎯⎯ Failed Tests 1[\s\S]*AssertionError/);
  assert.ok(!testFailureExcerpt(bad).includes('pass line'));
  const tsc = ['> tsc --noEmit', 'src/a.ts(3,1): error TS2322: Type x', 'src/b.ts(9,2): error TS2304: Cannot find name y', 'ELIFECYCLE'].join('\n');
  assert.match(typecheckExcerpt(tsc), /^2 error line\(s\)\nsrc\/a\.ts/);
});

test('check cache: tree key follows package inputs, ignores Markdown, stores only fresh passes', () => {
  const repo = mkdtempSync(join(tmpdir(), 'cache-repo-'));
  const g = (...a) => spawnSync('git', a, { cwd: repo, encoding: 'utf8' });
  g('init', '-q');
  mkdirSync(join(repo, 'client/src'), { recursive: true });
  mkdirSync(join(repo, 'server/src'), { recursive: true });
  writeFileSync(join(repo, 'client/src/a.ts'), 'export const a = 1;\n');
  writeFileSync(join(repo, 'server/src/s.ts'), 'export const s = 1;\n');
  writeFileSync(join(repo, '.gitignore'), 'node_modules/\n');
  g('add', '-A');
  g('-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-qm', 'init');
  const k0 = treeKey(repo, 'client');
  assert.match(k0, /^[0-9a-f]{40}$/);
  writeFileSync(join(repo, 'client/README.md'), 'docs\n');
  mkdirSync(join(repo, 'client/node_modules'), { recursive: true });
  writeFileSync(join(repo, 'client/node_modules/x.js'), 'x');
  writeFileSync(join(repo, 'server/src/s.ts'), 'export const s = 2;\n');
  assert.equal(treeKey(repo, 'client'), k0, 'Markdown, ignored files and other packages do not change the key');
  writeFileSync(join(repo, 'client/src/new.ts'), 'export {};\n');
  const k1 = treeKey(repo, 'client');
  assert.notEqual(k1, k0, 'an untracked source file changes the key');
  assert.equal(spawnSync('git', ['status', '--porcelain'], { cwd: repo, encoding: 'utf8' }).stdout.includes('A '), false, 'the real index is untouched');

  const c = openCache(repo);
  assert.equal(c.get('client', 'typecheck'), null);
  c.put('client', 'typecheck', '', { summary: 'ok' });
  assert.equal(openCache(repo).get('client', 'typecheck').summary, 'ok');
  assert.equal(openCache(repo).get('client', 'test:full'), null, 'per check');
  c.put('server', 'test:full', '');
  assert.ok(openCache(repo).get('server', 'test:unit'), 'the whole suite implies the unit suite');
  c.put('client', 'test:files', 'a.test.ts');
  assert.equal(openCache(repo).get('client', 'test:files', 'b.test.ts'), null, 'per variant');
  writeFileSync(join(repo, 'client/src/a.ts'), 'export const a = 3;\n');
  assert.equal(openCache(repo).get('client', 'typecheck'), null, 'a changed file misses the cache');
  const key = cacheKey({ pkg: 'p', check: 'c', tree: 't' });
  putPass(c.dir, key, {}, 1000);
  assert.ok(getPass(c.dir, key, 1000 + TTL_MS - 1));
  assert.equal(getPass(c.dir, key, 1000 + TTL_MS + 1), null, 'passes expire');
});

// ── finish check scoped to the agent's own files ────────────────────────────
test('stop-check: only files the agent wrote count when its transcript is known', () => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'scope-')));
  const tr = [
    { type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Edit', input: { file_path: join(dir, 'server/src/a.ts') } }] } },
    { type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Write', input: { file_path: 'client/src/b.tsx' } }] } },
    { type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Read', input: { file_path: join(dir, 'server/src/c.ts') } }] } },
    { type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Write', input: { file_path: '/elsewhere/x.ts' } }] } },
  ].map((e) => JSON.stringify(e)).join('\n');
  assert.deepEqual([...touchedPaths(tr, dir)].sort(), ['client/src/b.tsx', 'server/src/a.ts']);
  const changed = ['server/src/a.ts', 'server/src/c.ts', 'client/src/b.tsx', 'mcp/src/other-agent.ts'];
  assert.deepEqual(scopePaths(changed, tr, dir), ['server/src/a.ts', 'client/src/b.tsx']);
  assert.deepEqual(scopePaths(changed, '', dir), changed, 'no transcript: every changed file');
});

// ── reviewer bash: the check script ────────────────────────────────────────
test('reviewer bash: verify.mjs with its own flags only; implementer and test-writer may run it', () => {
  for (const cmd of [
    'node .claude/agents/scripts/verify.mjs server --full --it',
    'cd server && node ../.claude/agents/scripts/verify.mjs server --related src/a.ts src/b.ts --no-lint',
    'node .claude/agents/scripts/verify.mjs client --files src/app/[id]/a.test.tsx --repeat 3 --no-cache',
  ]) assert.equal(checkReviewerCommand(cmd, 'verify'), null, cmd);
  for (const cmd of [
    'node .claude/agents/scripts/verify.mjs server --outputFile x',
    'node .claude/agents/scripts/verify.mjs server --repeat 99',
    'node .claude/agents/scripts/verify.mjs nope --full',
    'node other.mjs server',
    'node .claude/agents/scripts/verify.mjs server > out.txt',
    'node .claude/agents/scripts/verify.mjs server "src/*.ts"',
  ]) assert.ok(checkReviewerCommand(cmd, 'verify'), cmd);
  assert.ok(checkReviewerCommand('node .claude/agents/scripts/verify.mjs server', 'arch'), 'arch profile stays lint-only');
  const ctx = { cwd: ROOT, projectDir: ROOT };
  assert.equal(checkBash('node .claude/agents/scripts/verify.mjs server --related src/a.ts', ctx), null);
  assert.equal(checkTestWriterBash('node .claude/agents/scripts/verify.mjs client --files src/a.test.tsx --repeat 3 --no-lint', ctx), null);
});

// ── correctness-reviewer and the plan-verifier gap mode ─────────────────────
const CORR = (rows, verdict = 'CHANGES REQUESTED') => [`## Correctness Review\n**Verdict:** ${verdict} · Base \`origin/main\``, '### Findings',
  '| ID | Severity | Location | Failure scenario | Evidence | Direction |', '|---|---|---|---|---|---|', ...rows, '### Checked and clean\n- async'].join('\n');
test('stop-check correctness: path:line, a failure scenario, the severity scale, a consistent verdict', () => {
  const good = '| B1 | WARNING | `server/src/x/service.ts:41` | 0 files → throws, 500 instead of AC-4 | `files[0].path` | guard empty list |';
  assert.deepEqual(checkCorrectnessReport(CORR([good])), []);
  assert.deepEqual(checkCorrectnessReport(CORR(['| — | — | — | — | — | — |'], 'PASS')), [], 'no findings');
  const p = (rows, v) => checkCorrectnessReport(CORR(rows, v)).join('\n');
  assert.match(p([good.replace('`server/src/x/service.ts:41`', 'service')]), /B1 has no path:line/);
  assert.match(p([good.replace('0 files → throws, 500 instead of AC-4', '—')]), /B1 needs a concrete "Failure scenario"/);
  assert.match(p([good.replace('WARNING', 'HIGH')]), /B1: severity must be one of/);
  assert.match(p([good], 'PASS'), /Verdict is PASS, but 1 CRITICAL\/WARNING/);
  assert.deepEqual(checkCorrectnessReport(CORR([good.replace('WARNING', 'SUGGESTION')], 'PASS')), [], 'suggestions do not block a PASS');
  assert.match(checkCorrectnessReport('## Correctness Review\n### Findings\nNone.').join('\n'), /Missing "\*\*Verdict:\*\*/);
});

const GAP = (rows) => ['## Plan Gap Report', '**Overall:** GAPS FOUND · Implemented 1 · Missing 1', '### Matrix',
  '| ID | Source | Requirement | Verdict | Evidence |', '|---|---|---|---|---|', ...rows, '### Gaps to fix\n- S2: tab'].join('\n');
test('stop-check verifier: gap mode needs a gap report with a row per step and AC; a final run cannot return one', () => {
  const brief = `${VERIFY_BRIEF}\nMode: gap`;
  assert.ok(isGapBrief(brief) && isGapBrief('**Mode:** gap') && !isGapBrief(VERIFY_BRIEF));
  const rows = ['| S1 | plan | route | Implemented | `server/src/modules/x/routes.ts:12` |', '| S2 | plan | tab | Missing | no tab in `client/src/app/x/page.tsx:3` |'];
  assert.deepEqual(checkVerifierReport(GAP(rows), brief), []);
  const p = (r, b = brief) => checkVerifierReport(r, b).join('\n');
  assert.match(p(GAP([rows[0]])), /No matrix row for plan step\(s\): S2/);
  assert.match(p(GAP([rows[0].replace('`server/src/modules/x/routes.ts:12`', 'looks right'), rows[1]])), /S1: "Implemented" needs the path:line/);
  assert.match(p(GAP([rows[0].replace('Implemented', 'Met'), rows[1]])), /S1: gap verdict must be one of/);
  assert.match(p(matrix(['| S1 | plan | a | Inspection | Met | `a.ts:3` |', '| S2 | plan | b | Inspection | Met | `b.ts:3` |'])), /says "Mode: gap": return a "## Plan Gap Report"/);
  assert.match(p(GAP(rows), VERIFY_BRIEF), /final verification[\s\S]*not a gap report/);
});

// ── planner: anchors and execution batches ──────────────────────────────────
const step = (n, pkg, { modify = true, anchors = true } = {}) => [`**S${n} [${pkg}] s${n}**`, `- Files: ${modify ? 'modify' : 'create'} \`${pkg}/src/f${n}.ts\``,
  ...(anchors ? [`- Anchors: \`${pkg}/src/f${n}.ts:10\` — insert point`] : []), '- Covers: technical — x'].join('\n');
const BATCHES = (rows) => ['### Execution batches', '| Batch | Steps | Packages | After | Parallel with |', '|---|---|---|---|---|', ...rows].join('\n');
test('planner check: modifying steps need anchors; plans over 3 steps need execution batches with disjoint parallel packages', () => {
  assert.deepEqual(checkAnchors([step(1, 'server'), step(2, 'client', { modify: false, anchors: false })].join('\n')), []);
  assert.match(checkAnchors(step(1, 'server', { anchors: false })).join('\n'), /S1: modifies existing files, so add "- Anchors:/);
  assert.match(checkAnchors(step(1, 'server').replace(':10`', '`')).join('\n'), /S1: modifies/, 'an anchor needs a line');
  const three = [step(1, 'server'), step(2, 'server'), step(3, 'client')].join('\n');
  assert.deepEqual(checkBatches(three), [], 'three steps need no batches');
  const four = [step(1, 'server'), step(2, 'server'), step(3, 'client'), step(4, 'client')].join('\n');
  assert.match(checkBatches(four).join('\n'), /4 steps: add "### Execution batches"/);
  const ok = BATCHES(['| B1 | S1, S2 | server | — | B2 |', '| B2 | S3, S4 | client | — | B1 |']);
  assert.deepEqual(checkBatches(`${four}\n${ok}`), []);
  assert.match(checkBatches(`${four}\n${BATCHES(['| B1 | S1, S2 | server | — | — |', '| B2 | S2, S3 | client | B1 | — |'])}`).join('\n'), /S2 is in B1 and B2[\s\S]*miss step\(s\): S4/);
  assert.match(checkBatches(`${four}\n${BATCHES(['| B1 | S1, S2 | server | — | B2 |', '| B2 | S3, S4 | server, client | — | — |'])}`).join('\n'), /B1 and B2 run in parallel but both touch server/, 'one-sided parallel declaration still checked');
  const plan = PLAN([Q_MODE]).replace('**S1 [server] a**', four);
  assert.match(checkPlanReport(plan).join('\n'), /Execution batches/, 'wired into the plan check');
});

// ── /run-plan preflight (reuses the planner check) ──────────────────────────
test('run-plan preflight: passes an executable plan, reports batches and the recommended mode, fails anything else', async () => {
  const { preflight, recommendedMode, batches } = await import('../../skills/run-plan/scripts/preflight.mjs');
  const four = [step(1, 'server'), step(2, 'server'), step(3, 'client'), step(4, 'client')].join('\n');
  const plan = PLAN([Q_MODE]).replace('**S1 [server] a**', four) + '\n' + BATCHES(['| B1 | S1, S2 | server | — | B2 |', '| B2 | S3, S4 | client | — | B1 |']);
  const r = preflight(plan, () => null);
  assert.equal(r.ok, true, r.lines.join('\n'));
  assert.match(r.lines.join('\n'), /Steps: 4[\s\S]*B1\[S1, S2 · server · ‖ B2\][\s\S]*recommended by the plan: single[\s\S]*PREFLIGHT: PASS/);
  assert.deepEqual(batches(plan).map((b) => b.batch), ['B1', 'B2']);
  assert.equal(recommendedMode(PLAN(['1. Execution mode? — x. Options: a) Multi-agent: all (Recommended) b) Single agent'])), 'multi');
  const bad = preflight(PLAN([Q_MODE]).replace('**S1 [server] a**', four), () => null);
  assert.equal(bad.ok, false);
  assert.match(bad.lines.join('\n'), /Execution batches[\s\S]*PREFLIGHT: FAIL/);
  assert.match(preflight('some notes', () => null).lines.join('\n'), /Not a Development Plan/);
  assert.match(preflight(SPEC_PLAN({ spec: '`server/specs/SPEC-08-draft.md`' }), load).lines.join('\n'), /not approved[\s\S]*PREFLIGHT: FAIL/);
});
