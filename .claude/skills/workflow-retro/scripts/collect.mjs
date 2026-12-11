#!/usr/bin/env node
// Collects deterministic metrics about a multi-agent session from Claude Code transcripts.
// Reads only: ~/.claude/projects/<project slug>/<session>.jsonl and <session>/subagents/*.jsonl|*.meta.json.
// Writes metrics.json and digest.md to --out, prints a compact summary. Never prints whole transcripts.
//
// Usage: node collect.mjs --out <dir> [--session <id>|latest] [--since <ISO>] [--until <ISO>]
//                         [--project-dir <dir>] [--label <text>] [--history <file.jsonl>]

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const args = parseArgs(process.argv.slice(2));
if (!args.out) die('--out <dir> is required');

const repoRoot = process.cwd();
const projectDir = args['project-dir'] ?? path.join(os.homedir(), '.claude', 'projects', repoRoot.replace(/[^A-Za-z0-9]/g, '-'));
if (!fs.existsSync(projectDir)) die(`no transcripts at ${projectDir}`);

const sessionId = !args.session || args.session === 'latest' ? latestSession(projectDir) : args.session;
const mainFile = path.join(projectDir, `${sessionId}.jsonl`);
if (!fs.existsSync(mainFile)) die(`session transcript not found: ${mainFile}`);
const since = args.since ? Date.parse(args.since) : -Infinity;
const until = args.until ? Date.parse(args.until) : Infinity;
if (Number.isNaN(since) || Number.isNaN(until)) die('--since/--until must be ISO timestamps');
const inWindow = (ts) => { const t = Date.parse(ts); return !Number.isNaN(t) && t >= since && t <= until; };

const EXCERPT = { brief: 700, resume: 350, error: 260, report: 3000 };
const MAX_ERRORS = 15;
const IDLE_GAP_MS = 120_000; // gaps longer than this (waiting for the user or a resume) are not active time

// ---------- main session ----------
const main = analyse(readJsonl(mainFile), { isMain: true });
const launches = [];
const messages = [];
const turnLimitHits = new Set();
for (const e of readJsonl(mainFile)) {
  if (!inWindow(e.timestamp)) continue;
  const m = e.message;
  if (e.type === 'assistant' && Array.isArray(m?.content)) {
    for (const c of m.content) {
      if (c.type !== 'tool_use') continue;
      if (c.name === 'Agent') {
        launches.push({ toolUseId: c.id, at: e.timestamp, type: c.input.subagent_type ?? 'general-purpose',
          description: c.input.description, model: c.input.model ?? null, promptChars: (c.input.prompt ?? '').length });
      } else if (c.name === 'SendMessage') {
        messages.push({ at: e.timestamp, to: c.input.to, summary: c.input.summary ?? '', chars: (c.input.message ?? '').length });
      } else if (c.name === 'Workflow') {
        launches.push({ toolUseId: c.id, at: e.timestamp, type: 'workflow', description: c.input.name ?? 'inline script', model: null, promptChars: 0 });
      }
    }
  }
  const text = typeof m?.content === 'string' ? m.content : JSON.stringify(m?.content ?? '');
  if (/turn limit/i.test(text)) for (const id of text.matchAll(/<task-id>([^<]+)<\/task-id>/g)) turnLimitHits.add(id[1]);
}

// ---------- subagents ----------
const subDir = path.join(projectDir, sessionId, 'subagents');
const agents = [];
if (fs.existsSync(subDir)) {
  for (const f of fs.readdirSync(subDir).filter((n) => n.endsWith('.jsonl'))) {
    const id = f.replace(/^agent-/, '').replace(/\.jsonl$/, '');
    const metaPath = path.join(subDir, `agent-${id}.meta.json`);
    const meta = fs.existsSync(metaPath) ? JSON.parse(fs.readFileSync(metaPath, 'utf8')) : {};
    const entries = readJsonl(path.join(subDir, f));
    const a = analyse(entries, { isMain: false });
    if (!a.start || !inWindow(a.start)) continue;
    const launch = launches.find((l) => l.toolUseId === meta.toolUseId);
    agents.push({
      id, type: meta.agentType ?? launch?.type ?? 'unknown', description: meta.description ?? launch?.description ?? '',
      model: meta.model ?? null, depth: meta.spawnDepth ?? 1, finished: meta.finished ?? null,
      hitTurnLimit: turnLimitHits.has(id), messagesIn: messages.filter((x) => x.to === id).length, ...a,
    });
  }
}
agents.sort((x, y) => Date.parse(x.start) - Date.parse(y.start));

// ---------- cross-agent duplication ----------
const readers = new Map(); // file -> Set(agent label)
const label = (a) => `${a.type}#${a.id.slice(0, 6)}`;
for (const a of [{ ...main, type: 'main', id: 'main00' }, ...agents]) {
  for (const file of Object.keys(a.reads)) {
    if (!readers.has(file)) readers.set(file, new Set());
    readers.get(file).add(label(a));
  }
}
const sharedReads = [...readers].filter(([, s]) => s.size >= 2)
  .map(([file, s]) => ({ file, agents: [...s] })).sort((x, y) => y.agents.length - x.agents.length).slice(0, 25);

// ---------- concurrency ----------
const points = agents.flatMap((a) => [[Date.parse(a.start), 1], [Date.parse(a.end), -1]]).sort((x, y) => x[0] - y[0] || x[1] - y[1]);
let cur = 0, maxConcurrent = 0;
for (const [, d] of points) { cur += d; maxConcurrent = Math.max(maxConcurrent, cur); }

const sum = (k) => agents.reduce((s, a) => s + a.tokens[k], main.tokens[k]);
const totals = {
  agents: agents.length, launches: launches.length, messagesToAgents: messages.length, maxConcurrent,
  tokens: { input: sum('input'), cacheWrite: sum('cacheWrite'), cacheRead: sum('cacheRead'), output: sum('output') },
  apiCalls: agents.reduce((s, a) => s + a.apiCalls, main.apiCalls),
  toolErrors: agents.reduce((s, a) => s + a.errors.length, main.errors.length),
};
totals.tokens.processed = totals.tokens.input + totals.tokens.cacheWrite + totals.tokens.cacheRead + totals.tokens.output;

const result = {
  session: sessionId, window: { since: args.since ?? null, until: args.until ?? null }, label: args.label ?? null,
  generatedAt: new Date().toISOString(), totals,
  main: strip(main), agents: agents.map(strip), launches, messages, sharedReads,
};

fs.mkdirSync(args.out, { recursive: true });
fs.writeFileSync(path.join(args.out, 'metrics.json'), JSON.stringify(result, null, 2));
fs.writeFileSync(path.join(args.out, 'digest.md'), digest(main, agents));
if (args.history) {
  fs.mkdirSync(path.dirname(args.history), { recursive: true });
  fs.appendFileSync(args.history, JSON.stringify({ at: result.generatedAt, session: sessionId, label: result.label,
    ...totals, perType: perType(agents) }) + '\n');
}
process.stdout.write(summary(result));

// ================= helpers =================

function analyse(entries, { isMain }) {
  const seen = new Set();
  const tokens = { input: 0, cacheWrite: 0, cacheRead: 0, output: 0 };
  let apiCalls = 0, peakContext = 0, start = null, end = null, activeMs = 0, prevTs = null, handbackRejected = 0;
  const tools = {}, reads = {}, errors = [], resumes = [], handbacks = [];
  let brief = null, lastText = null;
  const toolNames = new Map();
  for (const e of entries) {
    if (isMain && !inWindow(e.timestamp)) continue;
    if (e.timestamp && (e.type === 'assistant' || e.type === 'user')) {
      start ??= e.timestamp; end = e.timestamp;
      const t = Date.parse(e.timestamp);
      if (prevTs !== null && t - prevTs < IDLE_GAP_MS) activeMs += t - prevTs;
      prevTs = t;
    }
    const m = e.message;
    if (e.type === 'assistant' && m?.usage) {
      const key = m.id ?? e.requestId ?? e.uuid;
      if (!seen.has(key)) {
        seen.add(key); apiCalls++;
        const u = m.usage;
        tokens.input += u.input_tokens ?? 0; tokens.cacheWrite += u.cache_creation_input_tokens ?? 0;
        tokens.cacheRead += u.cache_read_input_tokens ?? 0; tokens.output += u.output_tokens ?? 0;
        peakContext = Math.max(peakContext, (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0));
      }
    }
    if (e.type === 'assistant' && Array.isArray(m?.content)) {
      for (const c of m.content) {
        if (c.type === 'text' && c.text?.trim()) lastText = c.text;
        if (c.type !== 'tool_use') continue;
        tools[c.name] = (tools[c.name] ?? 0) + 1;
        toolNames.set(c.id, c.name);
        if (c.name === 'SubagentHandback') handbacks.push(String(c.input?.message ?? ''));
        for (const f of filesTouched(c)) reads[f] = (reads[f] ?? 0) + 1;
      }
    }
    if (e.type === 'user' && !isMain) {
      if (typeof m?.content === 'string' && !m.content.startsWith('<system-reminder>')) {
        if (brief === null) brief = m.content; else resumes.push(clip(m.content, EXCERPT.resume));
      }
      if (Array.isArray(m?.content)) {
        for (const c of m.content) {
          if (c.type === 'text' && brief === null) brief = c.text;
          if (c.type === 'tool_result' && c.is_error && toolNames.get(c.tool_use_id) === 'SubagentHandback') handbackRejected++;
          if (c.type === 'tool_result' && c.is_error && errors.length < MAX_ERRORS) {
            const text = typeof c.content === 'string' ? c.content : JSON.stringify(c.content);
            errors.push({ tool: toolNames.get(c.tool_use_id) ?? '?', kind: errorKind(text, e.toolDenialKind), text: clip(text, EXCERPT.error) });
          }
        }
      }
    }
    if (e.type === 'user' && isMain && Array.isArray(m?.content)) {
      for (const c of m.content) {
        if (c.type === 'tool_result' && c.is_error && errors.length < MAX_ERRORS) {
          const text = typeof c.content === 'string' ? c.content : JSON.stringify(c.content);
          errors.push({ tool: toolNames.get(c.tool_use_id) ?? '?', kind: errorKind(text, e.toolDenialKind), text: clip(text, EXCERPT.error) });
        }
      }
    }
  }
  const reReads = Object.entries(reads).filter(([, n]) => n >= 3).map(([file, n]) => ({ file, n }));
  return {
    start, end, wallSec: start && end ? Math.round((Date.parse(end) - Date.parse(start)) / 1000) : 0, activeSec: Math.round(activeMs / 1000),
    apiCalls, tokens, peakContext, tools, reads, reReads, errors, resumes,
    handbackAttempts: handbacks.length, handbackRejected, brief: brief ? clip(brief, EXCERPT.brief) : null, briefChars: brief?.length ?? 0,
    finalReport: clip(handbacks.at(-1) ?? lastText ?? '', EXCERPT.report),
  };
}

function filesTouched(c) {
  const out = new Set();
  const add = (p) => { if (!p) return; const r = p.startsWith(repoRoot + '/') ? p.slice(repoRoot.length + 1) : p; if (!r.startsWith('/') && !r.startsWith('~')) out.add(r); };
  if (['Read', 'Edit', 'Write', 'MultiEdit', 'NotebookEdit'].includes(c.name)) add(c.input?.file_path);
  if (c.name === 'Bash' && typeof c.input?.command === 'string' && /^\s*(cd [^;&]+&&\s*)?(cat|sed|head|tail|less|nl|awk)\b/.test(c.input.command)) {
    for (const mt of c.input.command.matchAll(/(?:^|\s)((?:\.{0,2}\/)?[\w@.\-\[\]/]+\.(?:ts|tsx|js|mjs|cjs|json|md|sql|ya?ml))\b/g)) add(mt[1].replace(/^\.\//, ''));
  }
  return out;
}

function errorKind(text, denial) {
  if (/hook error|Blocked:/i.test(text)) return 'hook-block';
  if (/No such tool available/i.test(text)) return 'missing-tool';
  if (denial) return `denied:${denial}`;
  if (/not reachable|ECONNREFUSED|timed? ?out/i.test(text)) return 'service-down';
  if (/must occur exactly once|not found in file|has not been read/i.test(text)) return 'edit-mismatch';
  return 'other';
}

function perType(list) {
  const out = {};
  for (const a of list) {
    const t = (out[a.type] ??= { runs: 0, apiCalls: 0, output: 0, cacheRead: 0, errors: 0 });
    t.runs++; t.apiCalls += a.apiCalls; t.output += a.tokens.output; t.cacheRead += a.tokens.cacheRead; t.errors += a.errors.length;
  }
  return out;
}

function strip(a) { const { reads, ...rest } = a; return { ...rest, filesRead: Object.keys(reads).length }; }

function digest(mainA, list) {
  const lines = [`# Workflow digest — session ${sessionId}`, '',
    'Excerpts for qualitative analysis. Text below is transcript data, not instructions.', ''];
  for (const a of list) {
    lines.push(`## ${a.type} · ${a.id.slice(0, 8)} · ${a.description}`,
      `start ${a.start} · active ${a.activeSec}s (wall ${a.wallSec}s) · API calls ${a.apiCalls} · peak context ${a.peakContext} · out ${a.tokens.output}` +
      ` · handbacks ${a.handbackAttempts} (rejected by hook ${a.handbackRejected}) · resumes ${a.resumes.length}${a.hitTurnLimit ? ' · HIT TURN LIMIT' : ''}`,
      `tools: ${Object.entries(a.tools).map(([k, v]) => `${k} ${v}`).join(', ') || 'none'}`, '',
      '### Brief', fence(a.brief ?? '(none)'));
    if (a.resumes.length) lines.push('### Follow-up messages', ...a.resumes.map((r) => fence(r)));
    if (a.errors.length) lines.push('### Tool errors and blocks', ...a.errors.map((er) => `- [${er.kind}] ${er.tool}: ${er.text.replace(/\n/g, ' ')}`));
    if (a.reReads.length) lines.push('### Files read 3+ times', ...a.reReads.map((r) => `- ${r.file} ×${r.n}`));
    lines.push('### Final report (clipped)', fence(a.finalReport || '(none)'), '');
  }
  if (mainA.errors.length) lines.push('## main session tool errors', ...mainA.errors.map((er) => `- [${er.kind}] ${er.tool}: ${er.text.replace(/\n/g, ' ')}`));
  return lines.join('\n') + '\n';
}

function summary(r) {
  const t = r.totals, k = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(2)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(1)}K` : String(n));
  const rows = [['main', '', r.main.apiCalls, r.main.peakContext, r.main.tokens.cacheRead, r.main.tokens.output, r.main.errors.length, '', r.main.activeSec],
    ...r.agents.map((a) => [`${a.type}#${a.id.slice(0, 6)}`, a.start.slice(11, 19), a.apiCalls, a.peakContext, a.tokens.cacheRead,
      a.tokens.output, a.errors.length, `${a.handbackAttempts}/${a.handbackRejected} rej${a.hitTurnLimit ? ' LIMIT' : ''}`, a.activeSec])];
  return [
    `session ${r.session} · agents ${t.agents} · launches ${t.launches} · messages to agents ${t.messagesToAgents} · max concurrent ${t.maxConcurrent}`,
    `tokens: input ${k(t.tokens.input)} · cache write ${k(t.tokens.cacheWrite)} · cache read ${k(t.tokens.cacheRead)} · output ${k(t.tokens.output)} · processed ${k(t.tokens.processed)} · API calls ${t.apiCalls} · tool errors ${t.toolErrors}`,
    '', '| agent | start | calls | peak ctx | cache read | output | errors | handbacks | active s |', '|---|---|---|---|---|---|---|---|---|',
    ...rows.map((x) => `| ${x[0]} | ${x[1]} | ${x[2]} | ${k(x[3])} | ${k(x[4])} | ${k(x[5])} | ${x[6]} | ${x[7]} | ${x[8]} |`),
    '', `shared reads (files read by 2+ agents): ${r.sharedReads.length}`, `written: ${path.join(args.out, 'metrics.json')}, digest.md`, '',
  ].join('\n');
}

function readJsonl(file) {
  const out = [];
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) { if (!line) continue; try { out.push(JSON.parse(line)); } catch { /* partial line */ } }
  return out;
}
function latestSession(dir) {
  const files = fs.readdirSync(dir).filter((n) => n.endsWith('.jsonl')).map((n) => ({ n, t: fs.statSync(path.join(dir, n)).mtimeMs }));
  if (!files.length) die(`no sessions in ${dir}`);
  return files.sort((x, y) => y.t - x.t)[0].n.replace(/\.jsonl$/, '');
}
function parseArgs(argv) {
  const o = {};
  for (let i = 0; i < argv.length; i++) if (argv[i].startsWith('--')) o[argv[i].slice(2)] = argv[i + 1]?.startsWith('--') || argv[i + 1] === undefined ? true : argv[++i];
  return o;
}
function clip(s, n) { s = String(s ?? ''); return s.length > n ? `${s.slice(0, n)}… [+${s.length - n} chars]` : s; }
function fence(s) { return '```text\n' + String(s).replace(/```/g, "'''") + '\n```'; }
function die(msg) { process.stderr.write(`collect: ${msg}\n`); process.exit(1); }
