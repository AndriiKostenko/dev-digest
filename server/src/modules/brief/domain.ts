import type {
  BlastRadius,
  BriefGeneration,
  BriefInput,
  BriefInputKind,
  PrIntentRecord,
  ReviewFocusItem,
  Risk,
  SmartDiff,
  SmartDiffRole,
} from '@devdigest/shared';
import {
  hunkHeadersFromPatch,
  newSideRanges,
  type BriefBlastInput,
  type BriefCallerInput,
  type BriefPromptInput,
  type FitBriefFactsResult,
  type LineRange,
} from '@devdigest/reviewer-core';
import {
  FOCUS_REASON_MAX_CHARS,
  INPUT_REASONS,
  MAX_REVIEW_FOCUS,
  MAX_RISK_FILE_REFS,
  MAX_RISKS,
  RISK_EXPLANATION_MAX_CHARS,
  RISK_KIND_MAX_CHARS,
  RISK_TITLE_MAX_CHARS,
  SUMMARY_MAX_CHARS,
} from './constants.js';

/**
 * Domain ring of the PR brief (SPEC-04): pure rules. Input statuses (AC-33–AC-36),
 * validation of model output against the server's own file and line sets
 * (AC-37–AC-39, D7), output caps (AC-40, D6) and staleness (D8).
 */

/** A changed file of the PR as stored in `pr_files`. */
export interface BriefChangedFile {
  path: string;
  additions: number;
  deletions: number;
  /** Null for binary files or when GitHub omitted the patch. */
  patch: string | null;
}

// ------------------------------------------------------------- statuses

/** What the service gathered, before any budget cut. A `null` source failed to load (or does not exist). */
export interface BriefSources {
  /** The PR's current head SHA. */
  headSha: string;
  description: string | null;
  fileCount: number;
  /** Stored intent; null when none is stored. */
  intent: PrIntentRecord | null;
  /** True when reading the intent failed (not the same as "not derived"). */
  intentFailed?: boolean;
  /** Blast radius; null when it could not be computed. */
  blast: BlastRadius | null;
  /** Smart Diff; null when it could not be computed. */
  smartDiff: SmartDiff | null;
  /** Spec documents read and, when there are none, why. */
  specs: { count: number; missingReason: string | null };
}

function blank(s: string | null | undefined): boolean {
  return !s || s.trim().length === 0;
}

function linkedIssues(intent: PrIntentRecord | null) {
  return (intent?.sources ?? []).filter((s) => s.kind === 'linked_issue');
}

/** Status of each input before the budget (AC-34, AC-35, AC-36, D4). */
export function baseInputs(src: BriefSources): BriefInput[] {
  const out: BriefInput[] = [];

  if (src.intentFailed) out.push({ kind: 'intent', status: 'missing', reason: INPUT_REASONS.unreadable });
  else if (!src.intent) out.push({ kind: 'intent', status: 'missing', reason: INPUT_REASONS.intentNotDerived });
  else if (isStale(src.intent.head_sha, src.headSha)) {
    out.push({ kind: 'intent', status: 'truncated', reason: INPUT_REASONS.intentOlderHead });
  } else out.push({ kind: 'intent', status: 'used' });

  out.push(
    linkedIssues(src.intent).length > 0 ? { kind: 'linked_issue', status: 'used' } : { kind: 'linked_issue', status: 'empty' },
  );

  if (!src.blast) out.push({ kind: 'blast', status: 'missing', reason: INPUT_REASONS.unreadable });
  else if (src.blast.changed_symbols.length === 0) {
    out.push({ kind: 'blast', status: 'missing', reason: src.blast.degraded_reason ?? INPUT_REASONS.blastNoSymbols });
  } else if (src.blast.degraded) {
    out.push({ kind: 'blast', status: 'truncated', reason: src.blast.degraded_reason ?? INPUT_REASONS.blastDegraded });
  } else out.push({ kind: 'blast', status: 'used' });

  out.push(src.fileCount > 0 ? { kind: 'files', status: 'used' } : { kind: 'files', status: 'empty' });

  if (!src.smartDiff) out.push({ kind: 'smart_diff', status: 'missing', reason: INPUT_REASONS.unreadable });
  else out.push(src.fileCount > 0 ? { kind: 'smart_diff', status: 'used' } : { kind: 'smart_diff', status: 'empty' });

  out.push(blank(src.description) ? { kind: 'description', status: 'empty' } : { kind: 'description', status: 'used' });

  out.push(
    src.specs.count > 0
      ? { kind: 'specs', status: 'used' }
      : { kind: 'specs', status: 'missing', reason: src.specs.missingReason ?? INPUT_REASONS.unreadable },
  );
  return out;
}

/**
 * Merge budget cuts and per-kind token counts into the input statuses (AC-33, X7).
 * A cut `used` input becomes `truncated` with the cut as reason; an input that is
 * already truncated keeps its reason and gets the cut appended. `missing`/`empty`
 * inputs are not changed by a cut.
 */
export function mergeCuts(inputs: BriefInput[], fit: Pick<FitBriefFactsResult, 'cuts' | 'tokens'>): BriefInput[] {
  return inputs.map((input) => {
    const next: BriefInput = { ...input };
    const cut = fit.cuts[input.kind];
    if (cut && (input.status === 'used' || input.status === 'truncated')) {
      next.status = 'truncated';
      next.reason = input.status === 'truncated' && input.reason ? `${input.reason}; ${cut}` : cut;
    }
    const tokens = fit.tokens[input.kind];
    if (tokens !== undefined && (next.status === 'used' || next.status === 'truncated')) next.tokens = tokens;
    return next;
  });
}

// --------------------------------------------------------- prompt input

/**
 * The reviewer-core prompt input from the gathered sources. Files carry only
 * hunk headers (never patch bodies, AC-32); the intent's linked issues are listed
 * on their own and left out of its source list.
 */
export function toPromptInput(args: {
  title: string;
  description: string | null;
  files: BriefChangedFile[];
  intent: PrIntentRecord | null;
  blast: BlastRadius | null;
  smartDiff: SmartDiff | null;
  specs: { path: string; text: string }[];
}): BriefPromptInput {
  const roles = new Map<string, { role: SmartDiffRole; findingLines: number[] }>();
  for (const group of args.smartDiff?.groups ?? []) {
    for (const f of group.files) roles.set(f.path, { role: group.role, findingLines: f.finding_lines });
  }
  return {
    title: args.title,
    description: args.description,
    files: args.files.map((f) => ({
      path: f.path,
      additions: f.additions,
      deletions: f.deletions,
      role: roles.get(f.path)?.role ?? null,
      hunkHeaders: hunkHeadersFromPatch(f.patch),
      findingLines: roles.get(f.path)?.findingLines ?? [],
    })),
    totalFiles: args.files.length,
    intent: args.intent
      ? {
          summary: args.intent.summary,
          inScope: args.intent.in_scope,
          outOfScope: args.intent.out_of_scope,
          sources: args.intent.sources
            .filter((s) => s.kind !== 'linked_issue')
            .map((s) => ({ kind: s.kind, ref: s.ref, status: s.status })),
        }
      : null,
    linkedIssues: linkedIssues(args.intent).map((s) => ({ ref: s.ref, status: s.status })),
    blast: args.blast ? toBlastInput(args.blast) : null,
    specs: args.specs,
  };
}

/** Every blast caller with the changed symbol it calls. */
export function blastCallers(blast: BlastRadius | null): BriefCallerInput[] {
  return (blast?.downstream ?? []).flatMap((d) =>
    d.callers.map((c) => ({ symbol: d.symbol, name: c.name, file: c.file, line: c.line })),
  );
}

function unique(items: string[]): string[] {
  return [...new Set(items)];
}

function toBlastInput(blast: BlastRadius): BriefBlastInput {
  const callers = blastCallers(blast);
  return {
    summary: blast.summary,
    symbols: blast.changed_symbols.map((s) => ({ name: s.name, file: s.file, kind: s.kind })),
    callers,
    totalCallers: callers.length,
    endpoints: unique(blast.downstream.flatMap((d) => d.endpoints_affected)),
    crons: unique(blast.downstream.flatMap((d) => d.crons_affected)),
    degradedReason: blast.degraded_reason ?? (blast.degraded ? INPUT_REASONS.blastDegraded : null),
  };
}

// ------------------------------------------------------------ validation

const LINE_SUFFIX = /:\d+(?:-\d+)?$/;
const LEADING = /^(?:\.\/|\/)+/;

/** D7: trim, drop a leading `./` or `/`, drop a trailing `:<n>` or `:<n>-<m>`. */
export function normalisePath(raw: string): string {
  return raw.trim().replace(LINE_SUFFIX, '').replace(LEADING, '').trim();
}

/** New-side line ranges per changed file (D7, X2). A file without a patch gets no ranges. */
export function buildChangedRanges(files: Pick<BriefChangedFile, 'path' | 'patch'>[]): Map<string, LineRange[]> {
  const out = new Map<string, LineRange[]>();
  for (const f of files) {
    const key = normalisePath(f.path);
    out.set(key, [...(out.get(key) ?? []), ...newSideRanges(f.patch)]);
  }
  return out;
}

/** Blast caller files and the lines per caller file: the second allowed set (D7). */
export function buildCallerSets(callers: Pick<BriefCallerInput, 'file' | 'line'>[]): {
  callerFiles: Set<string>;
  callerLines: Map<string, Set<number>>;
} {
  const callerFiles = new Set<string>();
  const callerLines = new Map<string, Set<number>>();
  for (const c of callers) {
    const key = normalisePath(c.file);
    callerFiles.add(key);
    const lines = callerLines.get(key) ?? new Set<number>();
    lines.add(c.line);
    callerLines.set(key, lines);
  }
  return { callerFiles, callerLines };
}

export interface ValidationSets {
  /** Changed files (keys) and their new-side ranges. */
  changedRanges: Map<string, LineRange[]>;
  /** Lines of blast callers, per caller file. */
  callerLines: Map<string, Set<number>>;
  callerFiles: Set<string>;
}

export interface ValidatedGeneration {
  summary: string;
  risks: Risk[];
  review_focus: ReviewFocusItem[];
  dropped: { risks: number; review_focus: number };
}

function inRanges(ranges: LineRange[] | undefined, line: number): boolean {
  return (ranges ?? []).some((r) => line >= r.start && line <= r.end);
}

/**
 * AC-37–AC-39: keep model items that point at the server's own sets, in model
 * order, and count what was dropped. Paths are stored normalised.
 */
export function validateGeneration(gen: BriefGeneration, sets: ValidationSets): ValidatedGeneration {
  const allowedFile = (p: string) => sets.changedRanges.has(p) || sets.callerFiles.has(p);

  const risks: Risk[] = [];
  let droppedRisks = 0;
  for (const risk of gen.risks) {
    const refs = unique(risk.file_refs.map(normalisePath).filter((p) => p.length > 0 && allowedFile(p)));
    if (refs.length === 0) droppedRisks++;
    else risks.push({ ...risk, file_refs: refs });
  }

  const review_focus: ReviewFocusItem[] = [];
  let droppedFocus = 0;
  for (const item of gen.review_focus) {
    const file = normalisePath(item.file);
    // The model schema types `line` only; a stored focus line is a positive integer.
    const ok =
      Number.isInteger(item.line) &&
      item.line >= 1 &&
      ((sets.changedRanges.has(file) && inRanges(sets.changedRanges.get(file), item.line)) ||
        (sets.callerLines.get(file)?.has(item.line) ?? false));
    if (ok) review_focus.push({ ...item, file });
    else droppedFocus++;
  }

  return { summary: gen.summary, risks, review_focus, dropped: { risks: droppedRisks, review_focus: droppedFocus } };
}

// ------------------------------------------------------------------ caps

/** Clip to `max` characters, ending with "…" when clipped. */
export function clip(s: string, max: number): string {
  const text = s.trim();
  return text.length <= max ? text : `${text.slice(0, Math.max(0, max - 1)).trimEnd()}…`;
}

/** AC-40, D6: text clipped, counts cut in model order. Count cuts are not "dropped". */
export function capBrief(v: ValidatedGeneration): ValidatedGeneration {
  return {
    summary: clip(v.summary, SUMMARY_MAX_CHARS),
    risks: v.risks.slice(0, MAX_RISKS).map((r) => ({
      ...r,
      kind: clip(r.kind, RISK_KIND_MAX_CHARS),
      title: clip(r.title, RISK_TITLE_MAX_CHARS),
      explanation: clip(r.explanation, RISK_EXPLANATION_MAX_CHARS),
      file_refs: r.file_refs.slice(0, MAX_RISK_FILE_REFS),
    })),
    review_focus: v.review_focus
      .slice(0, MAX_REVIEW_FOCUS)
      .map((f) => ({ ...f, reason: clip(f.reason, FOCUS_REASON_MAX_CHARS) })),
    dropped: v.dropped,
  };
}

// ----------------------------------------------------------- staleness

/** D8: a brief (or intent) is stale when it was built for another head SHA. */
export function isStale(builtForHeadSha: string, currentHeadSha: string): boolean {
  return builtForHeadSha !== currentHeadSha;
}

/** AC-45: input statuses for the log line (no reasons, which may quote repo text). */
export function inputStatuses(inputs: BriefInput[]): { kind: BriefInputKind; status: BriefInput['status'] }[] {
  return inputs.map((i) => ({ kind: i.kind, status: i.status }));
}
