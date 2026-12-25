/** Eval pipeline constants (SPEC-05). Request/size limits live in `contracts/eval.ts`. */

/** At most this many cases of one run execute at the same time (Non-functional: run throughput). */
export const EVAL_RUN_CONCURRENCY = 2;

/** Per-case deadline, passed to the engine as the request abort signal (AC-28). */
export const EVAL_CASE_DEADLINE_MS = 120_000;

/** Default and maximum number of runs in an agent's history (AC-46). */
export const EVAL_HISTORY_LIMIT = 50;

/** Recent runs across agents on the Eval Dashboard (AC-59). */
export const EVAL_DASHBOARD_RECENT_LIMIT = 20;

/** A case name derived from a finding title is at most this long (AC-4). */
export const EVAL_DRAFT_NAME_MAX = 60;

/** The reason a boot reaper writes on runs left `running` (AC-30). */
export const EVAL_INTERRUPTED_REASON = 'interrupted by server restart';
