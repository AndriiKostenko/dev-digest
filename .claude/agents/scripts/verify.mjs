#!/usr/bin/env node
// One command for an agent's package checks: typecheck, tests and (server) lint:arch, in a single Bash call.
// Prints a short summary (counts, skipped tests, the first failing lines); full output goes to log files under
// <git dir>/agent-checks/logs/. Passes are cached by a tree hash of the package's inputs
// (.claude/skills/pr-self-review/scripts/lib/check-cache.mjs), so the finish hook, plan-verifier and
// /pr-self-review reuse them instead of running the same checks again.
//
// Usage (from anywhere in the repo):
//   node .claude/agents/scripts/verify.mjs <server|client|reviewer-core|mcp|e2e> [tests] [options]
// Tests (pick one; none = typecheck and lint:arch only):
//   --related <src files…>   tests that import the given source files (vitest related): use after each step
//   --files <test files…>    exactly these test files
//   --full                   the package's whole suite (server: without *.it.test.ts unless --it)
// Options:
//   --it                     server: include *.it.test.ts (needs Docker; DOCKER_HOST is taken from the docker context)
//   --no-typecheck  --no-lint  --no-cache
//   --repeat <n>             run the selected tests n times (flakiness check; never cached)
// Exit code: 0 all passed, 1 a check failed, 2 usage error.
import { spawnSync, execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { openCache } from '../../skills/pr-self-review/scripts/lib/check-cache.mjs';

export const PACKAGES = ['server', 'client', 'reviewer-core', 'mcp', 'e2e'];
const PNPM = new Set(['server', 'client']);
const MINUTE = 60_000;
/** This Mac runs several agents at once (user CLAUDE.md); Vitest 2.1 needs both flags (root INSIGHTS.md). */
export const WORKERS = ['--maxWorkers=2', '--minWorkers=1'];
const IT_EXCLUDE = ['--exclude', '**/*.it.test.ts'];

const USAGE = 'usage: verify.mjs <server|client|reviewer-core|mcp|e2e> [--related <files…> | --files <files…> | --full] [--it] [--no-typecheck] [--no-lint] [--no-cache] [--repeat <n>]';

/** @returns {{ pkg, mode, files, it, typecheck, lint, cache, repeat } | { error }} */
export function parseArgs(argv) {
  const o = { pkg: null, mode: null, files: [], it: false, typecheck: true, lint: true, cache: true, repeat: 1 };
  let collecting = false;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--related' || a === '--files' || a === '--full') {
      if (o.mode) return { error: `only one of --related, --files, --full (${USAGE})` };
      o.mode = a.slice(2);
      collecting = a !== '--full';
      continue;
    }
    if (a === '--it') o.it = true;
    else if (a === '--no-typecheck') o.typecheck = false;
    else if (a === '--no-lint') o.lint = false;
    else if (a === '--no-cache') o.cache = false;
    else if (a === '--repeat') {
      const n = Number(argv[++i]);
      if (!Number.isInteger(n) || n < 1 || n > 5) return { error: '--repeat takes a number from 1 to 5' };
      o.repeat = n;
    } else if (a.startsWith('-')) return { error: `unknown option ${a} (${USAGE})` };
    else if (!o.pkg) o.pkg = a;
    else if (collecting) o.files.push(a);
    else return { error: `unexpected argument ${a} (${USAGE})` };
    if (a.startsWith('--')) collecting = false;
  }
  if (!PACKAGES.includes(o.pkg)) return { error: USAGE };
  if ((o.mode === 'related' || o.mode === 'files') && !o.files.length) return { error: `--${o.mode} needs at least one file` };
  if (o.pkg === 'e2e' && o.mode) return { error: 'e2e flows need the full stack: run them from the main session (e2e/README.md)' };
  if (o.it && o.pkg !== 'server') return { error: '--it applies to server only' };
  return o;
}

/** `server/src/x.ts`, `./src/x.ts` or `src/x.ts` → `src/x.ts` (relative to the package). */
export function toPackagePath(pkg, file) {
  return file.replace(/^\.\//, '').replace(new RegExp(`^(?:\\.\\./)*${pkg.replace(/[-]/g, '\\-')}/`), '');
}

/** The cache name of a test selection: `test:unit`/`test:full` (whole suite), `test:related`, `test:files`. */
export function testCheck(o) {
  if (o.mode === 'full') return o.pkg === 'server' && !o.it ? 'test:unit' : 'test:full';
  return `test:${o.mode}`;
}

/** [cmd, args] for the selected tests. */
export function testCommand(o) {
  const files = o.files.map((f) => toPackagePath(o.pkg, f));
  const exclude = o.pkg === 'server' && !o.it ? IT_EXCLUDE : [];
  const sub =
    o.mode === 'related' ? ['related', '--run', ...files, '--passWithNoTests']
      : o.mode === 'files' ? ['run', ...files]
        : ['run', ...(o.pkg === 'reviewer-core' ? ['--passWithNoTests'] : [])];
  const args = [...sub, ...exclude, ...WORKERS, '--reporter=dot'];
  return PNPM.has(o.pkg) ? ['pnpm', ['exec', 'vitest', ...args]] : ['npx', ['--no-install', 'vitest', ...args]];
}

export function scriptCommand(pkg, script) {
  return PNPM.has(pkg) ? ['pnpm', [script]] : ['npm', ['run', '--silent', script]];
}

const ANSI = /\u001b\[[0-9;]*[A-Za-z]/g;
export const stripAnsi = (s) => String(s ?? '').replace(ANSI, '');

/** Counts from vitest's summary lines. */
export function vitestSummary(output) {
  const text = stripAnsi(output);
  const line = (label) => text.match(new RegExp(`^\\s*${label}\\s+(.+)$`, 'm'))?.[1]?.trim() ?? '';
  const files = line('Test Files');
  const tests = line('Tests');
  const n = (s, word) => Number(s.match(new RegExp(`(\\d+) ${word}`))?.[1] ?? 0);
  return {
    files,
    tests,
    failed: n(tests, 'failed') + n(files, 'failed'),
    skipped: n(tests, 'skipped') + n(tests, 'todo'),
    noTests: /No test files found/i.test(text),
  };
}

/** The failing part of a vitest run: its "Failed Tests" section, or the last lines. */
export function testFailureExcerpt(output, max = 40) {
  const lines = stripAnsi(output).split('\n');
  const start = lines.findIndex((l) => /Failed Tests? \d+|FAIL\s/.test(l));
  const from = start >= 0 ? lines.slice(start) : lines.slice(-max);
  return from.filter((l) => l.trim()).slice(0, max).join('\n');
}

/** tsc errors only: "N errors" plus the first lines with `error TS`. */
export function typecheckExcerpt(output, max = 30) {
  const lines = stripAnsi(output).split('\n');
  const errs = lines.filter((l) => /error TS\d+/.test(l));
  if (!errs.length) return lines.filter((l) => l.trim()).slice(-max).join('\n');
  return [`${errs.length} error line(s)`, ...errs.slice(0, max)].join('\n');
}

function dockerHost() {
  try {
    const h = execFileSync('docker', ['context', 'inspect', '--format', '{{.Endpoints.docker.Host}}'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 10_000 }).trim();
    return h || null;
  } catch {
    return null;
  }
}

function run(cmd, args, { cwd, timeout, env }) {
  const started = Date.now();
  const r = spawnSync(cmd, args, { cwd, timeout, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024 });
  return {
    ok: r.status === 0,
    output: `${r.stdout ?? ''}${r.stderr ?? ''}${r.error ? `\n${r.error.message}` : ''}`,
    secs: ((Date.now() - started) / 1000).toFixed(1),
    timedOut: r.error?.code === 'ETIMEDOUT',
  };
}

function main() {
  const o = parseArgs(process.argv.slice(2));
  if (o.error) {
    console.error(o.error);
    process.exit(2);
  }
  const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
  const cwd = join(root, o.pkg);
  const cache = o.cache ? openCache(root) : null;
  const logDir = cache ? join(cache.dir, 'logs') : null;
  const env = { ...process.env, FORCE_COLOR: '0', NO_COLOR: '1' };
  if (o.it && !env.DOCKER_HOST) {
    const h = dockerHost();
    if (h) env.DOCKER_HOST = h;
  }
  const out = [];
  let failed = false;

  const log = (name, text) => {
    if (!logDir) return '';
    try {
      mkdirSync(logDir, { recursive: true });
      const p = join(logDir, `${o.pkg}-${name.replace(/[^\w-]/g, '_')}.log`);
      writeFileSync(p, text);
      return relative(root, p);
    } catch {
      return '';
    }
  };

  /** @returns {boolean} passed */
  const step = ({ name, check, variant = '', cmd, timeout, excerpt, summarize = () => '', cacheable = true }) => {
    const hit = cacheable && cache?.get(o.pkg, check, variant);
    if (hit) {
      out.push(`✓ ${name} — cached pass (${new Date(hit.at).toLocaleTimeString()})${hit.summary ? `: ${hit.summary}` : ''}`);
      return true;
    }
    const r = run(cmd[0], cmd[1], { cwd, timeout, env });
    const logPath = log(name, `$ ${cmd[0]} ${cmd[1].join(' ')}\n\n${r.output}`);
    const summary = summarize(r.output);
    if (r.ok) {
      out.push(`✓ ${name} (${r.secs}s)${summary ? `: ${summary}` : ''}`);
      if (cacheable) cache?.put(o.pkg, check, variant, { summary });
      return true;
    }
    failed = true;
    out.push(`✖ ${name} (${r.secs}s)${r.timedOut ? ' — timed out' : ''}${summary ? `: ${summary}` : ''}${logPath ? ` — log ${logPath}` : ''}`);
    out.push(excerpt(r.output).split('\n').map((l) => `    ${l}`).join('\n'));
    return false;
  };

  if (o.typecheck) {
    step({ name: 'typecheck', check: 'typecheck', cmd: scriptCommand(o.pkg, 'typecheck'), timeout: 5 * MINUTE, excerpt: typecheckExcerpt });
  }
  if (o.lint && o.pkg === 'server') {
    step({ name: 'lint:arch', check: 'lint:arch', cmd: scriptCommand('server', 'lint:arch'), timeout: 3 * MINUTE, excerpt: (s) => stripAnsi(s).trim().split('\n').slice(-20).join('\n') });
  }
  if (o.mode) {
    const cmd = testCommand(o);
    const check = testCheck(o);
    const variant = o.mode === 'full' ? '' : [...o.files].map((f) => toPackagePath(o.pkg, f)).sort().join(',');
    const summarize = (s) => {
      const v = vitestSummary(s);
      if (v.noTests) return 'no test files matched';
      return [v.files && `files ${v.files}`, v.tests && `tests ${v.tests}`].filter(Boolean).join(' · ');
    };
    let skippedSeen = 0;
    let passes = 0;
    for (let i = 1; i <= o.repeat; i++) {
      const name = o.repeat > 1 ? `tests ${o.mode} run ${i}/${o.repeat}` : `tests ${o.mode}`;
      const ok = step({
        name,
        check,
        variant,
        cmd,
        timeout: 10 * MINUTE,
        excerpt: testFailureExcerpt,
        summarize: (s) => {
          skippedSeen = Math.max(skippedSeen, vitestSummary(s).skipped);
          return summarize(s);
        },
        cacheable: o.repeat === 1,
      });
      if (ok) passes++;
    }
    // Repeats always run; once every run passed, the result is cached like a single run (the finish check reuses it).
    if (o.repeat > 1 && passes === o.repeat) cache?.put(o.pkg, check, variant, { summary: `${passes}/${o.repeat} runs passed` });
    if (skippedSeen) out.push(`! ${skippedSeen} test(s) skipped: skipped tests are not passing tests${o.pkg === 'server' && o.it ? ' (integration tests skip without a container runtime)' : ''}.`);
  }
  if (!o.typecheck && !o.mode && !(o.lint && o.pkg === 'server')) out.push('Nothing selected: pass --related, --files or --full, or keep typecheck on.');
  console.log(`verify ${o.pkg}${cache?.tree(o.pkg) ? ` @ tree ${cache.tree(o.pkg).slice(0, 10)}` : ''}`);
  console.log(out.join('\n'));
  console.log(failed ? 'RESULT: FAIL' : 'RESULT: PASS');
  process.exit(failed ? 1 : 0);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) main();
