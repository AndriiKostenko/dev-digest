/* Pure helpers for EvalCaseEditor: parse the Expected output JSON against the expectation
   contract, build the "Finding skeleton", and build the create/update body.

   The contract (`EvalExpectation`, limits) lives in @devdigest/shared, which client code may only
   `import type` (runtime imports break `next dev`). So the checks are mirrored here; the `typeof`
   and `Record<…, true>` annotations make typecheck fail when the contract values change. */
import type {
  EVAL_DIFF_MAX as CONTRACT_DIFF_MAX,
  EVAL_EXPECTATIONS_MAX as CONTRACT_EXPECTATIONS_MAX,
  EVAL_META_BODY_MAX as CONTRACT_META_BODY_MAX,
  EVAL_META_TITLE_MAX as CONTRACT_META_TITLE_MAX,
  EVAL_NAME_MAX as CONTRACT_NAME_MAX,
  EvalCaseInput,
  EvalExpectation,
  EvalExpectationKind,
  FindingCategory,
  Severity,
} from "@devdigest/shared";
import { SEVERITY_LEVELS } from "@/lib/severity";

export const EVAL_NAME_MAX: typeof CONTRACT_NAME_MAX = 80;
export const EVAL_DIFF_MAX: typeof CONTRACT_DIFF_MAX = 100_000;
export const EVAL_EXPECTATIONS_MAX: typeof CONTRACT_EXPECTATIONS_MAX = 50;
export const EVAL_META_TITLE_MAX: typeof CONTRACT_META_TITLE_MAX = 300;
export const EVAL_META_BODY_MAX: typeof CONTRACT_META_BODY_MAX = 20_000;

/* Sets of own keys, not `in` on the records: `in` also matches inherited Object.prototype keys
   ("constructor", "toString", "__proto__"), which the server rejects. */
const KIND_MAP: Record<EvalExpectationKind, true> = { must_find: true, must_not_flag: true };
const CATEGORY_MAP: Record<FindingCategory, true> = { bug: true, security: true, perf: true, style: true, test: true };
const KINDS = new Set<string>(Object.keys(KIND_MAP));
const CATEGORIES = new Set<string>(Object.keys(CATEGORY_MAP));
const SEVERITIES = new Set<string>(SEVERITY_LEVELS satisfies readonly Severity[]);

export type ParseResult =
  | { ok: true; value: EvalExpectation[] }
  | { ok: false; error: "invalid_json" }
  | { ok: false; error: "too_many"; max: number }
  | { ok: false; error: "invalid_field"; path: string };

const isInt = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v);
const isOptString = (v: unknown) => v === undefined || typeof v === "string";

/** The first failing field of one expectation (relative path), or null when it is valid. */
function firstInvalidField(raw: unknown): string | null {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return "";
  const e = raw as Record<string, unknown>;
  if (typeof e.kind !== "string" || !KINDS.has(e.kind)) return ".kind";
  if (typeof e.file !== "string" || e.file.length === 0) return ".file";
  if (!isInt(e.start_line) || e.start_line < 1) return ".start_line";
  if (e.end_line !== undefined && (!isInt(e.end_line) || e.end_line < e.start_line)) return ".end_line";
  if (e.severity !== undefined && (typeof e.severity !== "string" || !SEVERITIES.has(e.severity))) return ".severity";
  if (e.category !== undefined && (typeof e.category !== "string" || !CATEGORIES.has(e.category))) return ".category";
  if (!isOptString(e.title)) return ".title";
  if (!isOptString(e.note)) return ".note";
  return null;
}

/** Keep only the contract fields (the server's Zod object strips the rest too). */
function pick(e: Record<string, unknown>): EvalExpectation {
  const out: Record<string, unknown> = { kind: e.kind, file: e.file, start_line: e.start_line };
  for (const k of ["end_line", "severity", "category", "title", "note"] as const) {
    if (e[k] !== undefined) out[k] = e[k];
  }
  return out as EvalExpectation;
}

/**
 * Parse the Expected output editor text. Returns "invalid JSON", "too many", or the first failing
 * field path (`expectations[0].start_line`) so the editor can show it and keep Save disabled (AC-11).
 * Blank text is an empty list (an expect-clean case).
 */
export function parseExpectations(text: string): ParseResult {
  let data: unknown;
  if (text.trim() === "") data = [];
  else {
    try {
      data = JSON.parse(text);
    } catch {
      return { ok: false, error: "invalid_json" };
    }
  }
  if (!Array.isArray(data)) return { ok: false, error: "invalid_field", path: "expectations" };
  if (data.length > EVAL_EXPECTATIONS_MAX) return { ok: false, error: "too_many", max: EVAL_EXPECTATIONS_MAX };
  for (let i = 0; i < data.length; i++) {
    const field = firstInvalidField(data[i]);
    if (field !== null) return { ok: false, error: "invalid_field", path: `expectations[${i}]${field}` };
  }
  return { ok: true, value: data.map((e) => pick(e as Record<string, unknown>)) };
}

/** Pretty JSON for the Expected output editor. */
export function formatExpectations(list: readonly EvalExpectation[]): string {
  return JSON.stringify(list, null, 2);
}

const PLUS_FILE = /^\+\+\+ (?:b\/)?(.+)$/m;
const GIT_HEADER = /^diff --git a\/\S+ b\/(\S+)$/m;

/** New-side path of the first file in a unified diff, or null when the diff names none. */
export function firstDiffFile(diff: string): string | null {
  const plus = PLUS_FILE.exec(diff)?.[1]?.trim();
  if (plus && plus !== "/dev/null") return plus;
  return GIT_HEADER.exec(diff)?.[1] ?? null;
}

/**
 * Append a `must_find` template on the diff's first file at `start_line: 1` (AC-12). Returns null
 * when the current text is not a JSON array, so the user's text is never overwritten.
 */
export function appendSkeleton(text: string, diff: string): string | null {
  let list: unknown;
  try {
    list = text.trim() === "" ? [] : JSON.parse(text);
  } catch {
    return null;
  }
  if (!Array.isArray(list)) return null;
  const skeleton = { kind: "must_find", file: firstDiffFile(diff) ?? "", start_line: 1 };
  return JSON.stringify([...list, skeleton], null, 2);
}

export interface CaseForm {
  name: string;
  diff: string;
  prTitle: string;
  prBody: string;
}

/** The form passes the contract limits (name, diff, PR meta). Expectations are checked apart. */
export function isFormValid(form: CaseForm): boolean {
  const name = form.name.trim();
  return (
    name.length > 0 &&
    name.length <= EVAL_NAME_MAX &&
    form.diff.length > 0 &&
    form.diff.length <= EVAL_DIFF_MAX &&
    form.prTitle.length <= EVAL_META_TITLE_MAX &&
    form.prBody.length <= EVAL_META_BODY_MAX
  );
}

/** The create/update body. Notes and the source finding come from the case or draft being edited. */
export function toCaseInput(
  form: CaseForm,
  expectations: EvalExpectation[],
  base: Pick<EvalCaseInput, "notes" | "source_finding_id"> | undefined,
): EvalCaseInput {
  const meta = {
    ...(form.prTitle ? { pr_title: form.prTitle } : {}),
    ...(form.prBody ? { pr_body: form.prBody } : {}),
  };
  return {
    name: form.name.trim(),
    input_diff: form.diff,
    input_meta: Object.keys(meta).length > 0 ? meta : null,
    expectations,
    notes: base?.notes ?? null,
    source_finding_id: base?.source_finding_id ?? null,
  };
}

/** Form fields seeded from the case or draft being edited (empty for a new case). */
export function toForm(input: EvalCaseInput | undefined): CaseForm {
  return {
    name: input?.name ?? "",
    diff: input?.input_diff ?? "",
    prTitle: input?.input_meta?.pr_title ?? "",
    prBody: input?.input_meta?.pr_body ?? "",
  };
}
