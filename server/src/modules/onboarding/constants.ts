/** Onboarding tour (SPEC-03): budgets, limits and fixed names. */

/** Output cap of the single model call (AC-18). */
export const MAX_TOKENS = 4000;
/** Timeout of the single model call (AC-18). */
export const TIMEOUT_MS = 180_000;
/** Input budget of the prompt, counted after `wrapUntrusted` (AC-19, R8). */
export const FACT_BUDGET = 12_000;
/** Name of the structured-output schema (also the MockLLMProvider fixture key). */
export const SCHEMA_NAME = 'OnboardingDraft';

/** Byte cap of one manifest / compose / `.env.example` excerpt in the prompt (R8). */
export const MANIFEST_MAX_BYTES = 8_192;
/** Largest manifest read from the clone for parsing (scripts, dependencies, services). */
export const MANIFEST_READ_MAX_BYTES = 256 * 1024;
/** Compose files read at most. */
export const MAX_COMPOSE_FILES = 3;

/** Section limits (AC-50, AC-58, AC-63, AC-72). */
export const MAX_CRITICAL_PATHS = 8;
export const MAX_READING_PATH = 10;
export const MAX_FIRST_TASKS = 5;
/** Top-level folders shown in the architecture overview. */
export const MAX_FOLDERS = 12;
/** Ranked files described in the prompt, before the budget drops any (AC-19). */
export const PROMPT_RANKED_FILES = 40;
/** Container services listed in the stack. */
export const MAX_SERVICES = 20;

/** Length limits applied in code to model output (AC-66, D14). */
export const PROSE_MAX_CHARS = 1_200;
export const LINE_MAX_CHARS = 140;
/** A longer diagram is dropped, never cut (a cut diagram would not parse). */
export const DIAGRAM_MAX_CHARS = 4_000;

/** Kind of the repos module's clone job (`modules/repos/constants.ts` CLONE_JOB_KIND). */
export const CLONE_JOB_KIND = 'clone';

/**
 * Root-level manifest files read from the clone (AC-45), each with the fixed
 * `wrapUntrusted` label it gets in the prompt (R9: repo paths never become labels).
 * Lockfiles only count as present; their content is never read.
 */
export const MANIFEST_LABELS: Readonly<Record<string, string>> = {
  'package.json': 'manifest:package.json',
  '.env.example': 'manifest:env-example',
  Makefile: 'manifest:makefile',
  'pyproject.toml': 'manifest:pyproject.toml',
  'requirements.txt': 'manifest:requirements.txt',
  'go.mod': 'manifest:go.mod',
  'Cargo.toml': 'manifest:cargo.toml',
};
/** Label of every compose file excerpt; the file name goes inside the block. */
export const COMPOSE_LABEL = 'manifest:compose';
/** Other fixed labels of the prompt. */
export const FACTS_LABEL = 'facts';
export const TREE_LABEL = 'tree';

/** `docker-compose*.yml`, `compose*.yml` (and `.yaml`) at the clone root. */
export const COMPOSE_FILE = /^(docker-compose|compose)[A-Za-z0-9._-]*\.ya?ml$/;
/** Compose files `docker compose` finds without `-f`. */
export const DEFAULT_COMPOSE_FILES = ['compose.yaml', 'compose.yml', 'docker-compose.yaml', 'docker-compose.yml'];
/** A package script name safe to put in a command. */
export const SCRIPT_NAME = /^[A-Za-z0-9:._-]+$/;
/** Scripts that start the app locally, in order of preference (AC-54). */
export const DEV_SCRIPTS = ['dev', 'start'] as const;
