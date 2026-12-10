#!/usr/bin/env node
// PreToolUse hook for the `spec-creator` subagent (Write/Edit/MultiEdit/NotebookEdit/Read/Grep; Bash goes through
// planner-readonly-bash.mjs). The spec-creator may write only its own drafts:
//   <module>/specs/SPEC-NN-<slug>.md   one-module feature, module ∈ server, client, reviewer-core, e2e, mcp
//   docs/specs/SPEC-NN-<slug>.md       feature that spans several modules
// and only while the file stays `Status: draft`. It never touches approved or implemented specs, the older
// M*-*.md specs, specs/README.md or design files. A change to an approved spec is a new draft with `Supersedes:`.
// Reads follow implementer-guard (repo only, no .env), except images: the user may hand over design screenshots
// from anywhere (~/Downloads, Desktop), so Read of an image file is allowed outside the repo too.
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { isAbsolute, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { checkFile, checkGrep, toRepoPath } from './implementer-guard.mjs';

const WRITE_TOOLS = ['Write', 'Edit', 'MultiEdit', 'NotebookEdit'];
export const MODULES = ['server', 'client', 'reviewer-core', 'e2e', 'mcp'];
// Case-insensitive: on the default macOS filesystem `Server/Specs/spec-01-x.md` is the same file.
// Group 1 = the specs folder, group 2 = the number.
export const SPEC_PATH = new RegExp(String.raw`^((?:${MODULES.join('|')}|docs)/specs)/SPEC-(\d{2,})-([a-z0-9]+(?:-[a-z0-9]+)*)\.md$`, 'i');
export const IMAGE = /\.(png|jpe?g|webp|gif)$/i;
const STATUS_LINE = /^Status:[ \t]*(.*)$/im;

export const isSpecPath = (rel) => Boolean(rel && SPEC_PATH.test(rel));

/** The `Status:` value of a spec text, lower-cased; null when there is no Status line. */
export function specStatus(md) {
  const m = String(md ?? '').match(STATUS_LINE);
  return m ? m[1].trim().toLowerCase() : null;
}

/** A Status line in new text that is not exactly `Status: draft`. */
const setsOtherStatus = (text) =>
  [...String(text ?? '').matchAll(/^Status:[ \t]*(.*)$/gim)].some((m) => m[1].trim() !== 'draft');

/**
 * @param toolInput the tool's input (file_path, content, new_string, edits)
 * @param readCurrent (abs) => current file text, or null when the file does not exist
 * @returns {string|null} reason to block, or null to allow
 */
export function checkSpecCreatorFile(toolName, toolInput, projectDir, readCurrent = defaultRead) {
  const ti = toolInput ?? {};
  const filePath = ti.file_path ?? ti.notebook_path;
  if (toolName === 'Read' && isImageFile(filePath)) return null;
  // Outside-repo and .env checks only; the write allowlist below is stricter than implementer-guard's deny-list.
  const base = checkFile('Read', filePath, projectDir);
  if (base) return base;
  if (!WRITE_TOOLS.includes(toolName)) return null;
  const rel = toRepoPath(filePath, projectDir);
  if (toolName === 'NotebookEdit' || !isSpecPath(rel)) {
    return `${rel}: the spec-creator writes only its drafts, <module>/specs/SPEC-NN-<slug>.md ` +
      `(module: ${MODULES.join(', ')}) or docs/specs/SPEC-NN-<slug>.md for a cross-module feature. ` +
      'Put anything else in your report';
  }
  const abs = isAbsolute(filePath) ? filePath : resolve(projectDir, filePath);
  const current = readCurrent(abs);
  if (current !== null) {
    const status = specStatus(current);
    if (status !== 'draft') {
      return `${rel} has Status: ${status ?? '(none)'}; only drafts are editable. Write a new spec with ` +
        `"Supersedes: ${rel}" instead`;
    }
  }
  if (toolName === 'Write') {
    if (specStatus(ti.content) !== 'draft' || setsOtherStatus(ti.content)) {
      return `${rel}: a spec you write must say exactly "Status: draft"; the user approves it, not you`;
    }
    return null;
  }
  // Judge the file the edit would produce, not the fragment: `: draft` → `: approved` has no Status line in new_string.
  const edits = toolName === 'MultiEdit' ? ti.edits ?? [] : [ti];
  const result = applyEdits(current ?? '', edits);
  if (newStringsSetStatus(edits) || specStatus(result) !== 'draft' || setsOtherStatus(result)) {
    return `${rel}: the file must keep exactly "Status: draft"; approved and implemented are set by the user`;
  }
  return null;
}

const newStringsSetStatus = (edits) => edits.some((e) => setsOtherStatus(e?.new_string));

/** Apply Edit/MultiEdit replacements in order, like the tools do (first match, or all with replace_all). */
export function applyEdits(text, edits) {
  let out = String(text);
  for (const e of edits) {
    const from = String(e?.old_string ?? '');
    const to = String(e?.new_string ?? '');
    if (!from || !out.includes(from)) continue; // the tool itself fails on a missing old_string
    out = e?.replace_all ? out.split(from).join(to) : out.replace(from, () => to);
  }
  return out;
}

/** An absolute path whose real target (symlinks resolved) is an image file; a `*.png` link to `~/.ssh/id_rsa` is not. */
export function isImageFile(filePath) {
  if (typeof filePath !== 'string' || !isAbsolute(filePath) || !IMAGE.test(filePath)) return false;
  try {
    return IMAGE.test(realpathSync(filePath));
  } catch {
    return true; // missing file: Read fails on its own, and there is nothing to leak
  }
}

function defaultRead(abs) {
  try {
    return existsSync(abs) ? readFileSync(abs, 'utf8') : null;
  } catch {
    return '';
  }
}

function main() {
  let input;
  try {
    input = JSON.parse(readFileSync(0, 'utf8') || '{}');
  } catch {
    process.stderr.write('spec-creator-guard: could not parse hook input; blocking.\n');
    process.exit(2);
  }
  if (![...WRITE_TOOLS, 'Read', 'Grep'].includes(input.tool_name)) process.exit(0);
  const projectDir = process.env.CLAUDE_PROJECT_DIR || input.cwd || process.cwd();
  const ti = input.tool_input ?? {};
  const reason = input.tool_name === 'Grep' ? checkGrep(ti, projectDir) : checkSpecCreatorFile(input.tool_name, ti, projectDir);
  if (!reason) process.exit(0);
  process.stderr.write(`Blocked by spec-creator-guard: ${reason}.\n`);
  process.exit(2);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) main();
