// Reading SPEC-NN specs from other hooks: the plan's `Spec:` line and a spec's acceptance criteria.
// Shared by planner-stop-check (every step covers ACs) and reviewer-stop-check (plan-verifier has a row per AC).
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { sections, parseCriteria, splitVerify } from '../spec-creator-stop-check.mjs';

const SPEC_FILE = /((?:server|client|reviewer-core|e2e|mcp|docs)\/specs\/[\w.-]+\.md)/g;

/** The plan's `Spec:` line: spec paths it names, and whether it declares a technical task. */
export function planSpecs(text) {
  const value = String(text ?? '').match(/^\s*\**Spec\**:\**[ \t]*(.*)$/im)?.[1] ?? null;
  if (value === null) return { line: false, paths: [], technical: false };
  const paths = [...new Set([...value.matchAll(SPEC_FILE)].map((m) => m[1]))];
  return { line: true, paths, technical: !paths.length && /\btechnical\b/i.test(value) };
}

/** Acceptance criteria of a spec text: [{ n, kinds }], or [] when it has none (e.g. an older M*-*.md spec). */
export function specCriteria(md) {
  const ac = sections(md).find((x) => x.title === 'Acceptance criteria (EARS)');
  return ac ? parseCriteria(ac.body).items.map((it) => ({ n: it.n, kinds: splitVerify(it.text).kinds })) : [];
}

/** `SPEC-07` key from a spec path or id ("07", 7). */
export const specKey = (x) => `SPEC-${Number(String(x).match(/(\d+)/)?.[1] ?? 0)}`;

/** Loader for repo-relative spec paths: text, or null when the file does not exist. */
export const specLoader = (projectDir) => (rel) =>
  existsSync(join(projectDir, rel)) ? readFileSync(join(projectDir, rel), 'utf8') : null;
