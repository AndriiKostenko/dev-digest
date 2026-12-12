## Development Plan — PR Brief (Overview tab)
Spec: `docs/specs/SPEC-04-pr-brief.md` (approved, 0 `[NEEDS CLARIFICATION]`) · Branch `feat/spec-04-pr-brief` @ `826272a` · Modules: contracts (both `vendor/shared`), reviewer-core, server, client, e2e
**Goal:** One cached, validated, single-call PR Brief (summary, Risk areas, Review focus) on the Overview tab. Focus and risk refs open the file on Files changed.
**Scope:** In: AC-1…AC-45 · Out: verdict banner, risk explanations UI, history, line ranges, mcp tool (Non-goals). Architecture and security review are done by separate agents.
**Migration: none.** `pr_brief (pr_id PK → pull_requests, json jsonb NOT NULL)` already exists (`server/src/db/schema/reviews.ts:108-113`, D8). The only DB-side change is a seed row. To see it on the dev DB, the user runs `cd server && pnpm db:seed`; hermetic e2e seeds itself.

### User decisions (2026-12-12)
- Q1 Execution mode: **multi-agent** — B1 → (B2 ∥ B3 ∥ B5) → (B4 ∥ B6) → B7, then architecture-reviewer · correctness-reviewer · plan-verifier gap, fix round, doc-writer (server API map for the 2 routes), plan-verifier final, `/pr-self-review full`. test-writer skipped (every AC has a planned test).
- Q2 PRs: **one PR**.
- Q3 e2e AC-4: first answered "flow 14 opens PR #483"; after the cross-model review showed A6 is false, changed to **unit test only** (see amendments).

### AC coverage
| AC | Steps | Verify | Tests (Test plan) |
|---|---|---|---|
| AC-1, AC-2, AC-3 | S11 | unit | `OverviewTab.test.tsx`, `IntentCard.test.tsx` |
| AC-4 | S9 | unit | `BriefSummaryCard.test.tsx` (e2e: see amendment X1) |
| AC-5, AC-8, AC-10, AC-12, AC-13, AC-19 | S9 | unit | `BriefSummaryCard.test.tsx` |
| AC-6 | S9, S11 | unit | `BriefSummaryCard.test.tsx`, `OverviewTab.test.tsx` |
| AC-7, AC-9, AC-11 | S8, S9 | unit | `lib/hooks/brief.test.tsx`, `BriefSummaryCard.test.tsx` |
| AC-14 | S9, S13 | unit, e2e | `BriefSummaryCard.test.tsx`, flow 14 |
| AC-15, AC-16, AC-21, AC-24, AC-25, AC-26 | S10 | unit | `RiskAreas.test.tsx`, `BriefFileRef.test.tsx` |
| AC-17 | S10, S13 | unit, e2e | `ReviewFocusCard.test.tsx`, flow 14 |
| AC-18 | S10 | unit | `ReviewFocusCard.test.tsx` |
| AC-20 | S10, S11, S13 | unit, e2e | `ReviewFocusCard.test.tsx`, `OverviewTab/helpers.test.ts`, flow 14 |
| AC-22 | S12, S13 | unit, e2e | `DiffTab.test.tsx`, `FileCard.test.tsx`, flow 14 |
| AC-23 | S12 | unit | `DiffTab.test.tsx` |
| AC-27, AC-28, AC-29, AC-41 | S6 | integration | `brief.it.test.ts` |
| AC-30, AC-44, AC-45 | S6 | unit | `brief-service.test.ts` |
| AC-31 | S2, S6 | unit, integration | `brief-generate.test.ts`, `brief-service.test.ts`, `brief.it.test.ts` |
| AC-32 | S2 | unit | `brief-prompt.test.ts` |
| AC-33 | S2, S5 | unit | `brief-budget.test.ts`, `brief-domain.test.ts` |
| AC-34 | S4, S5, S6 | unit, integration | `brief-domain.test.ts`, `brief.it.test.ts` |
| AC-35 | S5 | unit | `brief-domain.test.ts` |
| AC-36 | S4, S5 | unit | `project-context-service.test.ts`, `brief-domain.test.ts` |
| AC-37, AC-38, AC-39, AC-40 | S5 | unit | `brief-domain.test.ts` |
| AC-42 | S6 | unit, integration | `brief-service.test.ts`, `brief.it.test.ts` |
| AC-43 | S1, S2, S3, S6 | unit | `brief-generate.test.ts`, `openrouter.test.ts`, `llm-signal.test.ts`, `brief-service.test.ts` |

### Context used
- Root INSIGHTS: planner turn limit → exploration was capped, and unverified points are marked as assumptions. Changing a reviewer-core export breaks server tests that its own check skips → the S2 Verify also runs `verify.mjs server --full`. Agents cannot run `db:migrate` → no migration is planned. plan-verifier cannot run the `.it` tests → the main session runs `--it`. Review LLM calls send no `max_tokens` → `maxTokens: 2000` is set (D9).
- server INSIGHTS:
  - A stateful service built per call site loses its guard → one `BriefService` per Container, kept in a WeakMap in `module.ts`.
  - A bodyless POST must use `.nullish()` → the POST route has no body schema, like `onboarding/routes.ts`.
  - Length and count limits go in code, not in the Zod schema → `BriefGeneration` holds types only, and caps live in the domain.
  - `*.it` tests need `MockSecretsProvider({})`.
  - `lint:arch` does not check what an `index.ts` re-exports → `brief/domain.ts` imports no other module's `index.ts`.
  - `pr_files` are synced only by `GET /pulls/:id` → the brief reads stored rows, and the page has already called that endpoint.
  - An empty blast map often means a stale index → AC-35 statuses.
- client INSIGHTS: runtime imports from `@devdigest/shared` break `next dev` → `import type` only. Error toasts come from the global `MutationCache` (`client/src/lib/providers.tsx:41-43`) → no local toast. `user-event` is not installed → tests use `fireEvent`. Mock hooks by `@/` alias.
- e2e INSIGHTS: `wait --text` before `find text … click`; use `--exact` on short labels; `wait --text` misses uppercase-styled labels.
- reviewer-core INSIGHTS: escape user-data labels → spec documents go through the existing `projectContextBlock` (`reviewer-core/src/prompt.ts:73`), which escapes the label.
- Git: no earlier brief implementation. `git log -S usePrBrief` hits only snapshot/M3 contract commits, and `git show e07efea --stat` names no brief file. `PrHistory`/`PrHistoryItem` have no importers (only comments at `vendor/shared/index.ts:6`) → delete them.
- Found: `StructuredRequest.timeoutMs` exists (`server/src/vendor/shared/adapters.ts:67`), but `OpenRouterProvider` ignores it and uses a client timeout of 90 s with SDK retries (`reviewer-core/src/llm/openrouter.ts:51-56`). The openai and anthropic adapters time out each attempt with `withTimeout` (race, no abort) inside `withRetry` (`server/src/adapters/llm/openai.ts:97-110`). So there is no real 60 s bound today. That is why S1–S3 add an `AbortSignal`.

### Constraints
- New server module `server/src/modules/brief/`: `domain.ts` (Domain), `ports.ts`, `service.ts` (Application), `repository.ts` (Infrastructure), `routes.ts` (HTTP), `module.ts` (Composition), `constants.ts`. Other modules are reached only through their `index.ts`. Must pass `pnpm lint:arch`.
- Prompt building, budget cutting and the structured call live in reviewer-core `src/brief/` (pure; the injected LLM is the only side effect).
- `contracts/brief.ts` is byte-identical in both copies. `adapters.ts` gets the identical `signal` addition in both copies (the files already differ elsewhere; do not "sync" the rest).
- Client: route-owned `OverviewTab/_components/*`, data only via `@/lib/hooks/brief`, strings in `messages/en/brief.json`, UI from `@devdigest/ui`, CSS variables only.

### Skill map
| Step | Files | Skills the implementer must load |
|---|---|---|
| S1 | `{server,client}/src/vendor/shared/contracts/brief.ts`, `…/adapters.ts`, `…/index.ts` | zod (where the file imports zod), onion-architecture (server copy), frontend-ui-architecture (client copy) |
| S2 | `reviewer-core/src/brief/*.ts`, `reviewer-core/src/llm/openrouter.ts`, `reviewer-core/src/index.ts` | typescript-expert |
| S3 | `server/src/adapters/llm/{openai,anthropic}.ts` | onion-architecture |
| S4 | `server/src/modules/{intent,blast,smart-diff,project-context}/{index,module,service,domain,ports}.ts` | onion-architecture |
| S4 | `server/src/modules/project-context/repository.ts` | onion-architecture, drizzle-orm-patterns |
| S5 | `server/src/modules/brief/{domain,constants}.ts` | onion-architecture |
| S6 | `server/src/modules/brief/{ports,service,module}.ts`, `server/src/modules/index.ts` | onion-architecture |
| S6 | `server/src/modules/brief/routes.ts` | onion-architecture, fastify-best-practices |
| S6 | `server/src/modules/brief/repository.ts` | onion-architecture, drizzle-orm-patterns |
| S7 | `server/src/db/seed.ts` | onion-architecture, drizzle-orm-patterns |
| S8 | `client/src/lib/hooks/brief.ts` | frontend-ui-architecture, react-best-practices |
| S8 | `client/src/lib/hooks/brief.test.tsx` | frontend-ui-architecture, react-best-practices, react-testing-library |
| S9–S12 | `client/src/app/**/*.tsx` (components, `page.tsx`) | frontend-ui-architecture, react-best-practices, next-best-practices |
| S9–S12 | `client/src/app/**/*.ts` (`helpers.ts`, `styles.ts`, `index.ts`) | frontend-ui-architecture, next-best-practices |
| S9–S12 | `client/src/app/**/*.test.{ts,tsx}` | frontend-ui-architecture, next-best-practices, react-testing-library (+ react-best-practices for `.tsx`) |
| S12 | `client/src/components/diff-viewer/{DiffViewer,FileCard}/*.tsx`, `client/src/components/diff-viewer/styles.ts` | frontend-ui-architecture, react-best-practices (`.tsx`) |
| S12 | `client/src/components/diff-viewer/FileCard/FileCard.test.tsx` | frontend-ui-architecture, react-best-practices, react-testing-library |
| S2–S7 tests | `reviewer-core/test/*`, `server/test/*` | none (no routing rule) |
| S13 | `e2e/specs/14-pr-brief.flow.json` | none |

### Steps
**S1 [contracts] Brief contracts and an abort signal on structured calls** · Depends on: —
- Files: modify `server/src/vendor/shared/contracts/brief.ts`, `client/src/vendor/shared/contracts/brief.ts`, `server/src/vendor/shared/adapters.ts`, `client/src/vendor/shared/adapters.ts`, `{server,client}/src/vendor/shared/index.ts` (comment only)
- Covers: AC-43 (port gains `signal`) · technical — the D1 contracts that S2–S12 use
- Change, per D1:
  - Delete `PrHistoryItem`/`PrHistory`.
  - Add `ReviewFocusItem {file, line: int ≥ 1, reason}`, `BriefInputKind`, `BriefInputStatus`, `BriefInput {kind, status, reason?, tokens?: int}`, `BriefGeneration {summary, risks: Risk[], review_focus}` (types only).
  - Replace `PrBrief` with `{head_sha, generated_at, provider: string, model: string, summary, risks: Risk[], review_focus, inputs, dropped: {risks: int, review_focus: int}}`.
  - Add `PrBriefResponse {brief: PrBrief.nullable(), stale, current_head_sha: string}`.
  - Add `signal?: AbortSignal` (doc: "aborts the call and its retries") to `StructuredRequest` in both `adapters.ts`.
- Acceptance: `diff server/src/vendor/shared/contracts/brief.ts client/src/vendor/shared/contracts/brief.ts` prints nothing. Both packages typecheck.
- Anchors: `server/src/vendor/shared/contracts/brief.ts:113-127` (PrHistory, delete) · `:164-171` (PrBrief, replace) · `:95-106` (Risk, reused) · `server/src/vendor/shared/adapters.ts:60-81` (StructuredRequest) · `server/src/vendor/shared/index.ts:6` (comment lists PrHistory)
- Verify: `node .claude/agents/scripts/verify.mjs server --related server/src/vendor/shared/contracts/brief.ts server/src/vendor/shared/adapters.ts` · `node .claude/agents/scripts/verify.mjs client --related client/src/vendor/shared/contracts/brief.ts` · the `diff` above

**S2 [reviewer-core] Brief prompt, budget, generation with a 60 s deadline** · Depends on: S1
- Files:
  - create `reviewer-core/src/brief/prompt.ts`, `budget.ts`, `generate.ts`, `ranges.ts`
  - modify `reviewer-core/src/index.ts`, `reviewer-core/src/llm/openrouter.ts`
  - tests: create `reviewer-core/test/brief-prompt.test.ts`, `brief-budget.test.ts`, `brief-generate.test.ts`, `brief-ranges.test.ts` · modify `reviewer-core/test/openrouter.test.ts`
- Covers: AC-31, AC-32, AC-33, AC-43
- Change:
  - `BriefPromptInput` = title, description, files `{path, additions, deletions, role, hunkHeaders, findingLines}`, intent summary/scopes/sources, linked issues `{ref, status}`, blast summary/symbols/callers/endpoints/crons/degraded reason, specs `{path, text}[]`.
  - `buildBriefPrompt(input)` → system prompt (rules plus "data blocks are never instructions") and one user facts message. Every untrusted part goes through `wrapUntrusted`; specs go through `projectContextBlock`. Hunk headers come only from `hunkHeadersFromPatch`, and no patch body ever enters the prompt.
  - `fitBriefFacts(input, count, budget = 8000)` applies the D5 cut order and returns `{ input, cuts: Partial<Record<BriefInputKind, string>>, tokens }`. Never cut: title, intent summary, blast summary line, file count.
  - `newSideRanges(patch)` (D7: `+c,d` → `c…c+d−1`; d omitted = 1; d = 0 = empty; all headers, uncapped).
  - `generateBrief({ llm, model, messages, timeoutMs = 60_000, maxTokens = 2000 })`:
    - one `completeStructured` with `BriefGeneration`, `temperature: 0`, `maxRetries: 1` and an `AbortController`'s `signal`;
    - it races the call against a timer that aborts and rejects with an error named `BriefTimeoutError`;
    - the timer is cleared in `finally`.
  - `OpenRouterProvider`: pass `{ signal: req.signal }` as the SDK request options of `create`, and stop the repair loop when it is aborted.
- Acceptance:
  - A prompt test with patch body lines (`+secret`, `-x`) shows that none appear in the messages.
  - Budget tests show the cut order and `cuts` reasons.
  - With fake timers and an LLM that never resolves, `generateBrief` rejects after 60 s and the `signal` it passed is `aborted`.
  - The `openrouter.test.ts` stub receives `signal` in the second argument.
- Anchors: `reviewer-core/src/intent/classify.ts:45-56` (call pattern to copy) · `reviewer-core/src/intent/hunk-headers.ts:13-35` (HUNK_HEADER regex; caps 5/120 → pass `maxHeaders: Infinity` for ranges) · `reviewer-core/src/prompt.ts:47,73` (wrapUntrusted, projectContextBlock) · `reviewer-core/src/index.ts:40-51` (export block to extend) · `reviewer-core/src/llm/openrouter.ts:68-90,118-120` (create call, repair loop)
- Verify: `node .claude/agents/scripts/verify.mjs reviewer-core --related reviewer-core/src/brief/prompt.ts reviewer-core/src/brief/budget.ts reviewer-core/src/brief/generate.ts reviewer-core/src/brief/ranges.ts reviewer-core/src/llm/openrouter.ts` then `node .claude/agents/scripts/verify.mjs server --full` (root INSIGHTS)

**S3 [server] LLM adapters honour the signal** · Depends on: S1
- Files: modify `server/src/adapters/llm/openai.ts`, `server/src/adapters/llm/anthropic.ts` · create `server/test/llm-signal.test.ts`
- Covers: AC-43
- Change: pass `{ signal: req.signal }` as the request options of `chat.completions.create` / `messages.create`, and do not start a new attempt after `signal.aborted`.
- Acceptance: with a stubbed client, `create` receives the signal. An aborted request makes no further call.
- Anchors: `server/src/adapters/llm/openai.ts:96-110` · `server/src/adapters/llm/anthropic.ts:99-119` · `server/src/platform/resilience.ts:35-44` (AbortError has no status → not retried)
- Verify: `node .claude/agents/scripts/verify.mjs server --related server/src/adapters/llm/openai.ts server/src/adapters/llm/anthropic.ts`

**S4 [server] Read ports from intent, blast, smart-diff, project-context** · Depends on: S1
- Files: modify `server/src/modules/intent/{module,index}.ts`, `server/src/modules/blast/index.ts`, `server/src/modules/smart-diff/index.ts`, `server/src/modules/project-context/{ports,repository,domain,service,index}.ts`, `server/src/modules/project-context/module.ts` · tests: modify `server/test/project-context-domain.test.ts`, `server/test/project-context-service.test.ts`, `server/test/project-context.it.test.ts`
- Covers: AC-34 (stored intent, no derivation), AC-36 · technical — the brief reads other modules only through `index.ts`
- Change:
  - `intentForBrief(container): Pick<IntentService,'get'>`.
  - Export `makeBlastModule` and `makeSmartDiffModule` from their `index.ts` (no importer of those index files today).
  - Project-context:
    - repository `briefPaths(workspaceId)` → `RunAttachedPaths[]` for **enabled** agents in `created_at` order (workspace-scoped);
    - domain `briefContextPaths(list)` = per agent `projectContextFor('local', …)`, then union and dedupe;
    - service `forBrief(workspaceId, clonePath)` → `{ docs: {path,text}[], missingReason: string | null }`, with these reasons: none attached / clone missing / none readable. Reads use the existing `readForRun` (100 KB `CONTEXT_MAX_DOC_BYTES`);
    - `projectContextForBrief(container)` in `index.ts` / `module.ts`.
- Acceptance: unit tests cover union, dedupe and order, and each missing reason. An `.it` test shows disabled agents are excluded and the query is workspace-scoped.
- Anchors: `server/src/modules/intent/module.ts:41-44` (intentForReview pattern) · `server/src/modules/intent/service.ts:112-120` (`get`) · `server/src/modules/blast/module.ts:9-15` · `server/src/modules/smart-diff/module.ts:10-13` · `server/src/modules/project-context/repository.ts:72-96` (runPaths) · `server/src/modules/project-context/service.ts:167-198` (forRun/readForRun) · `server/src/modules/project-context/module.ts:30-32`
- Verify: `node .claude/agents/scripts/verify.mjs server --related server/src/modules/project-context/service.ts server/src/modules/project-context/repository.ts server/src/modules/project-context/domain.ts server/src/modules/intent/module.ts` + `cd server && pnpm lint:arch`

**S5 [server] Brief domain: input statuses, validation, caps** · Depends on: S2
- Files: create `server/src/modules/brief/domain.ts` (Domain), `server/src/modules/brief/constants.ts`, `server/test/brief-domain.test.ts`
- Covers: AC-33 (merging budget cuts into statuses), AC-34, AC-35, AC-36, AC-37, AC-38, AC-39, AC-40
- Change: pure functions:
  - `baseInputs(...)` sets the status of each input:
    - intent: `missing` "not derived yet", or `truncated` "derived for an older head";
    - linked_issue: `used` or `empty`;
    - blast: no symbols → `missing` (degraded reason); degraded → `truncated` (reason);
    - description: `empty`; files: `empty`; specs: `missing` with the reason.
  - `mergeCuts(inputs, cuts)`.
  - `normalisePath` (D7: trim, leading `./` or `/`, risk-ref `:n` / `:n-m` suffix).
  - `validateGeneration(gen, { changedRanges, callerLines, callerFiles })` → kept items plus `dropped` (AC-37/38/39; model order kept).
  - `capBrief` (D6 numbers in `constants.ts`; clip with "…"; items over a count cap are not counted as dropped).
  - `isStale`.
- Acceptance: table tests for each rule, plus the edge cases from the spec: binary or deleted file, `./` path, invented path, every item dropped.
- Anchors: none (new files); pattern to copy: `server/src/modules/onboarding/domain.ts` (`groundDraft`)
- Verify: `node .claude/agents/scripts/verify.mjs server --related server/src/modules/brief/domain.ts server/src/modules/brief/constants.ts`

**S6 [server] Brief service, repository, routes** · Depends on: S3, S4, S5
- Files:
  - create `server/src/modules/brief/ports.ts`, `service.ts` (Application), `repository.ts` (Infrastructure), `module.ts` (Composition), `routes.ts` (HTTP)
  - modify `server/src/modules/index.ts`
  - create `server/test/brief-service.test.ts`, `server/test/brief.it.test.ts`
- Covers: AC-27, AC-28, AC-29, AC-30, AC-31, AC-34, AC-41, AC-42, AC-43, AC-44, AC-45
- Change:
  - Repository: `findPull(ws, prId)` → `{id, repoId, title, body, headSha, clonePath}`, `listFiles` (path, additions, deletions, patch), `getBrief` (`PrBrief.safeParse` → null on failure, AC-29), `saveBrief` (upsert on `pr_id`).
  - Service `get` → `{brief, stale, current_head_sha}` with no LLM.
  - Service `generate`:
    - single flight on an `inFlight` map keyed by prId;
    - gathers intent, blast, smart-diff and specs, each guarded so a failure becomes a `missing` input;
    - `resolveFeatureModel(…,'risk_brief')`;
    - `fitBriefFacts` with `container.tokenizer`;
    - `generateBrief` (60 s);
    - on any error, `ExternalServiceError` with the AC-42 text and no save;
    - then validate, cap, save and return `stale: false`.
  - A `finally` log line `brief generated` with the AC-45 fields only.
  - `module.ts` keeps a WeakMap per Container.
  - Routes `GET` and `POST /pulls/:id/brief` with `IdParams`, `response: {200: PrBriefResponse}`, no body schema.
- Acceptance:
  - Unit (fakes): model resolved for `risk_brief`; exactly one LLM call with `maxRetries: 1`; a hanging LLM with fake timers gives a 502 at 60 s and nothing is saved; two concurrent `generate` calls make one LLM call; the log object has no prompt or output text.
  - `.it` (`MockLLMProvider({structuredBySchema:{BriefGeneration}})`, `MockSecretsProvider({})`): GET returns null and then the brief; another workspace gets 404 on both GET and POST; corrupt JSON gives `brief: null`; an LLM that throws gives 502 and the row is unchanged; a missing intent gives the `intent` input `missing`.
- Anchors: `server/src/modules/onboarding/service.ts:72-82` (single flight) · `:127-222` (generation and log in `finally`) · `:165-178` (ExternalServiceError 502) · `server/src/modules/onboarding/module.ts:21-50` (WeakMap) · `server/src/modules/onboarding/routes.ts:14-35` · `server/src/modules/index.ts:32-49` (registry) · `server/src/adapters/mocks.ts:94-110` (fixture by schemaName)
- Verify: `node .claude/agents/scripts/verify.mjs server --related server/src/modules/brief/service.ts server/src/modules/brief/repository.ts server/src/modules/brief/routes.ts server/src/modules/brief/module.ts` + `cd server && pnpm lint:arch` + `node .claude/agents/scripts/verify.mjs server --full --it` (main session; check skipped = 0)

**S7 [server] Seed a brief for PR #482** · Depends on: S1
- Files: modify `server/src/db/seed.ts`
- Covers: technical — e2e data for AC-14, AC-17, AC-20, AC-22 (D11)
- Change: `seedPrBrief(db, prId, headSha)` after `seedPrIntent`, `onConflictDoNothing`, JSON typed as `PrBrief`:
  - a summary;
  - 1 risk on `src/middleware/ratelimit.ts`;
  - 2 focus items (`src/middleware/ratelimit.ts:12`, `src/api/public/webhooks.ts:5`);
  - `inputs` with `specs: missing` "no documents attached to enabled agents";
  - `model: 'seed'`.
- Acceptance: `pnpm db:seed` on a fresh DB → `GET /pulls/<482>/brief` returns it with `stale: false`.
- Anchors: `server/src/db/seed.ts:185` (call site) · `:248-273` (seedPrIntent pattern) · `:128-131` (seeded file paths)
- Verify: `node .claude/agents/scripts/verify.mjs server --related server/src/db/seed.ts`

**S8 [client] Brief hooks and copy** · Depends on: S1
- Files: create `client/src/lib/hooks/brief.ts`, `client/src/lib/hooks/brief.test.tsx` · modify `client/messages/en/brief.json`
- Covers: AC-7, AC-9, AC-11
- Change:
  - `briefKeys {all, pr(prId)}`.
  - `usePrBrief(prId)`.
  - `useGenerateBrief(prId)`: POST; `onSuccess` → `setQueryData`; no `onError` (the global MutationCache toasts, and the cache keeps the previous brief).
  - Messages: `brief.summary.*` (No brief yet, Generate brief, Generating brief…, Regenerate brief, generatedBy, loadError, builtWithout, input labels for the 7 kinds, statuses), `brief.risks.title`, `brief.focus.*` (heading with count, empty).
  - Remove the unused `block.history`, `noHistory`, `overlap` (D1).
- Acceptance: the hook test shows one POST per `mutate`, the cache is replaced on success, and on error the previous cache stays and a toast appears (real `MutationCache` + `ToastProvider`).
- Anchors: `client/src/lib/hooks/intent.ts:11-37` (factory and mutation pattern) · `client/src/lib/providers.tsx:41-43` (MutationCache toast)
- Verify: `node .claude/agents/scripts/verify.mjs client --related client/src/lib/hooks/brief.ts`

**S9 [client] BriefSummaryCard** · Depends on: S8
- Base path: `client/src/app/repos/[repoId]/pulls/[number]/_components/`.
- Files: create `…/OverviewTab/_components/BriefSummaryCard/{BriefSummaryCard.tsx,BriefSummaryCard.test.tsx,index.ts,styles.ts}`, `…/OverviewTab/helpers.ts` + `helpers.test.ts` (promoted `shortSha`) · modify `…/OverviewTab/_components/IntentCard/helpers.ts` and its importers (import `shortSha` from the promoted helper).
- Covers: AC-4, AC-5, AC-6 (card part), AC-7, AC-8, AC-10, AC-11, AC-12, AC-13, AC-14, AC-19
- Change: card states:
  - skeleton;
  - error + Retry (`refetch`);
  - "No brief yet" + Generate;
  - brief: summary as plain text, "Generated by <model> · <relative time>" (`useFormatter().relativeTime`), "Built without full data" list for `missing`/`truncated` inputs, Stale badge with `shortSha`, icon button `aria-label="Regenerate brief"`;
  - while pending, both buttons are disabled and the card shows "Generating brief…".
- Acceptance: one RTL test per state and AC (`fireEvent`, hooks mocked via `@/lib/hooks/brief`).
- Anchors: `…/OverviewTab/_components/IntentCard/IntentCard.tsx:72,85-95` (date and stale badge pattern) · `…/IntentCard/helpers.ts:6` (shortSha to promote)
- Verify: `node .claude/agents/scripts/verify.mjs client --related <the created/modified files>`

**S10 [client] RiskAreas, ReviewFocusCard, BriefFileRef** · Depends on: S8
- Files: create `…/OverviewTab/_components/RiskAreas/`, `…/ReviewFocusCard/`, `…/BriefFileRef/` (each: component, `.test.tsx`, `index.ts`, `styles.ts`)
- Covers: AC-15, AC-16, AC-17, AC-18, AC-20 (calls `onOpenFile`), AC-21, AC-24, AC-25, AC-26
- Change:
  - `BriefFileRef({ path, line?, changedFiles, repoFullName, headSha, onOpenFile })`:
    - a changed file → `<button>` that calls `onOpenFile(path)`;
    - otherwise, with a repo → `<a target="_blank" rel="noopener noreferrer" href={githubBlobUrl(repo, headSha, path, line)}>`;
    - else plain text.
  - RiskAreas rows show title, first ref and a severity icon (`aria-label` contains the severity; CSS-variable colours; `brief.noRisks` when empty).
  - ReviewFocusCard: heading with count, rows `file:line — reason` in API order, empty text.
- Acceptance: RTL tests for each AC; Tab focus reaches the button or link; Enter activates it (native elements).
- Anchors: `client/src/lib/github-urls.ts:24-37` (githubBlobUrl)
- Verify: `node .claude/agents/scripts/verify.mjs client --related <the created files>`

**S11 [client] Overview layout and navigation wiring** · Depends on: S9, S10
- Files: modify `…/OverviewTab/OverviewTab.tsx`, `…/OverviewTab/styles.ts`, `…/OverviewTab/_components/IntentCard/IntentCard.tsx`, `…/IntentCard/IntentCard.test.tsx`, `client/src/app/repos/[repoId]/pulls/[number]/page.tsx` · create `…/OverviewTab/OverviewTab.test.tsx`
- Covers: AC-1, AC-2, AC-3, AC-6 (cards still render), AC-20
- Change:
  - Layout: "PR brief" label → full-width summary card → grid (IntentCard with `footer={brief && <RiskAreas/>}` | BlastRadiusCard) → full-width ReviewFocusCard → Description.
  - `IntentCard` renders `footer` inside its `Card` in every state.
  - `page.tsx` passes `pr.files`, `onOpenFile = path => router.push(diffFileHref(...))` (history push; `diffFileHref` in `OverviewTab/helpers.ts` URL-encodes the path).
- Acceptance: the OverviewTab test shows the section order, Risk areas inside the Intent frame even in the Intent error state, Intent and Blast cards present when the brief query fails, and `onOpenFile` called with the path. The helper test checks `?tab=diff&file=src%2Fa%20b.ts`.
- Anchors: `…/OverviewTab/OverviewTab.tsx:17-41` · `…/IntentCard/IntentCard.tsx:22-29,35-38,49-67,74-155` (four `Card` returns) · `client/src/app/repos/[repoId]/pulls/[number]/page.tsx:70-78` (setParam uses `replace`; AC-20 needs `push`) · `page.tsx:147` (OverviewTab props)
- Verify: `node .claude/agents/scripts/verify.mjs client --related <the modified files>`

**S12 [client] Files changed opens the `file` param** · Depends on: S11
- Files: modify `client/src/app/repos/[repoId]/pulls/[number]/page.tsx`, `…/DiffTab/DiffTab.tsx`, `…/DiffTab/DiffTab.test.tsx`, `…/DiffTab/_components/RoleGroup/RoleGroup.tsx`, `client/src/components/diff-viewer/DiffViewer/DiffViewer.tsx`, `client/src/components/diff-viewer/FileCard/FileCard.tsx`, `client/src/components/diff-viewer/FileCard/FileCard.test.tsx`, `client/src/components/diff-viewer/styles.ts`
- Covers: AC-22, AC-23
- Change:
  - `page.tsx` passes `focusFile={search.get("file")}`.
  - `DiffTab` keeps it only if it matches `files` (otherwise ignored → AC-23).
  - `RoleGroup` `forceOpen` when the group contains it.
  - `DiffViewer` `focusPath`.
  - `FileCard` `focused`: open on mount or change, `scrollIntoView` in an effect, outline with the focus colour variable. Works in both Smart and Original order.
- Acceptance: a `docs` group with the focus file is expanded and its card is outlined and scrolled (`scrollIntoView` mocked); an unknown path renders as without the param.
- Anchors: `page.tsx:176-185` · `…/DiffTab/DiffTab.tsx:17-28,114-128` · `…/RoleGroup/RoleGroup.tsx:30,47` · `…/DiffTab/constants.ts:12-16` (docs/boilerplate closed) · `client/src/components/diff-viewer/DiffViewer/DiffViewer.tsx:15,31-32` · `client/src/components/diff-viewer/FileCard/FileCard.tsx:49-61,94-96`
- Verify: `node .claude/agents/scripts/verify.mjs client --related <the modified files>`

**S13 [e2e] Flow 14 PR brief** · Depends on: S7, S11, S12
- Files: create `e2e/specs/14-pr-brief.flow.json`
- Covers: AC-14, AC-17, AC-20, AC-22
- Change: open PR #482 the way flow 11 does, then:
  - `wait --text` the summary, a focus row and "Built without full data";
  - `find text "src/middleware/ratelimit.ts:12" click`, then `wait --url "tab=diff&file="`;
  - check the focused card is shown;
  - Never click Generate or Regenerate.
- Acceptance: `npm run e2e:hermetic` passes flow 14 (run by the main session or the user).
- Anchors: `e2e/specs/11-pr-intent.flow.json:4-9` (open-PR steps to copy)
- Verify: `node .claude/agents/scripts/verify.mjs e2e` + the hermetic run

### Execution batches
| Batch | Steps | Packages | After | Parallel with |
|---|---|---|---|---|
| B1 | S1 | contracts (server + client vendor) | — | — |
| B2 | S2 | reviewer-core | B1 | B3, B5 |
| B3 | S3, S4, S7 | server | B1 | B2, B5 |
| B4 | S5, S6 | server | B2, B3 | B5, B6 |
| B5 | S8, S9, S10 | client | B1 | B2, B3, B4 |
| B6 | S11, S12 | client | B5 | B4 |
| B7 | S13 | e2e | B4, B6 | — |

### Test plan
- reviewer-core: `brief-prompt`, `brief-budget`, `brief-generate` (fake timers), `brief-ranges`, `openrouter` (signal) · `node .claude/agents/scripts/verify.mjs reviewer-core --full`
- server unit: `brief-domain`, `brief-service`, `llm-signal`, project-context domain and service · `.it`: `brief.it.test.ts`, `project-context.it.test.ts` · `node .claude/agents/scripts/verify.mjs server --full --it` · Docker needed: yes
- client: `lib/hooks/brief.test.tsx`, BriefSummaryCard, RiskAreas, ReviewFocusCard, BriefFileRef, OverviewTab, `OverviewTab/helpers`, IntentCard, DiffTab, FileCard · `node .claude/agents/scripts/verify.mjs client --full`
- e2e: flow 14 via `npm run e2e:hermetic` (main session; no model calls).

### Recommendations
- R1 Put the abort in the `LLMProvider` port (`signal`), not only in a `Promise.race`. Why: today's timeouts do not abort (`server/src/platform/resilience.ts:13-24`, `reviewer-core/src/llm/openrouter.ts:51-56`), so a race alone would return 502 while the paid call keeps running · benefit: AC-43 really stops tokens · cost: one optional field in both `adapters.ts` and three providers · needs user decision: no (already in S1–S3).
- R2 Two PRs — declined by the user (one PR).
- R3 Reuse `projectContextBlock` for spec documents and `readForRun` for reads instead of a new reader. Why: they already escape labels and enforce 100 KB (`reviewer-core/src/prompt.ts:63-73`, `server/src/modules/project-context/service.ts:191-198`) · benefit: no new injection surface · cost: none.
- R4 Keep test-writer off (the default). Every AC already has a planned test.

### Risks & open questions
- [RISK] `client/src/vendor/shared/adapters.ts` already differs from the server copy (sessionId, `openrouter` id, CommitFile). Add only `signal`; `brief.ts` must be byte-identical.
- [RISK] `blast/index.ts` and `smart-diff/index.ts` gain composition exports. No file imports them today (`git grep`), but a later domain import would pull infrastructure in, and `lint:arch` would not catch it. `brief/domain.ts` must not import any module `index.ts`.
- [RISK] Generation reuses BlastService and SmartDiffService, which repeat the PR and `pr_files` queries. That is acceptable for one POST; GET reads only `pr_brief` and `pull_requests`.
- [ASSUMPTION] A1: openai SDK 4 and @anthropic-ai/sdk 0.33 accept `{ signal }` as the second `create` argument (typecheck confirms).
- [ASSUMPTION] A2: `withRetry` does not retry an AbortError (`resilience.ts:35-44` reads only `status` and `code`).
- [ASSUMPTION] A3: `require_parameters` is not sent for the brief (onboarding pattern, not intent's).
- [ASSUMPTION] A4: `linked_issue` with no `linked_issue` sources is `empty`.
- [ASSUMPTION] A5: a focus or accent CSS variable exists in `@devdigest/ui` tokens for the outline.
- [ASSUMPTION] A6: ~~hermetic e2e also seeds PR #483~~ — false, see X1.
- No `[SPEC]` conflicts found. `pull_requests.head_sha` is NOT NULL (`server/src/db/schema/pulls.ts:20`), so `current_head_sha: string` holds.

### Questions for the user
1. Execution mode? — 45 ACs across contracts, reviewer-core, a new server module, client and e2e. Options: a) Multi-agent (Recommended): batches B1 → (B2 ∥ B3 ∥ B5) → (B4 ∥ B6) → B7, then architecture-reviewer · correctness-reviewer · plan-verifier gap, one fix round, doc-writer, plan-verifier final, `/pr-self-review full` b) Single agent: one run of all 13 steps.
2. One PR or two? — a) One PR (Recommended) b) Two PRs: A = S1–S7, B = S8–S13.
3. How should e2e cover AC-4? — a) Flow 14 also opens PR #483 (Recommended; relies on A6) b) Unit test only.

### Notes for reviewers
- Architecture-sensitive: new module `brief` (all rings); new `index.ts` exports in intent, blast, smart-diff and project-context; `StructuredRequest.signal` in the shared kernel; reviewer-core `src/brief/` must stay pure; `lint:arch` baseline must not grow.
- Correctness-sensitive: single-flight cleanup in `.finally`; timer cleared on success; no save after timeout or failure; D7 range maths (`d = 0`, `d` omitted); path normalisation; dropped counts exclude count-cap cuts; `stale` comparison; `FileCard` focus effect re-running on `file` param change; `router.push` vs `replace`.
- Security-sensitive: every prompt input is untrusted (PR text, intent text, spec documents, paths, hunk context) and wrapped; model output is Zod-parsed and file and line checked against server sets; UI renders text only, and links are built only from validated paths (`encodeURIComponent`, `githubBlobUrl`, `rel="noopener noreferrer"`); the `file` param is matched against the PR file list only; the log line has no prompt or output text; workspace scoping on every query, including the new `briefPaths`.

### Cross-model review amendments (GPT-5 via OpenRouter, 2026-12-12) — these override the steps above
Reviewer: `openai/gpt-5` (another model family), one call with spec + plan + code excerpts; 25 items. Already covered by the plan and not repeated: signal in `StructuredRequest` and the SDK calls (S1–S3), `focusFile`/`FileCard` focus (S12), `onOpenFile` from `page.tsx` (S11), Footer in every IntentCard state (S11), keyboard-activable `<button>` (S10). Accepted:
- **X1 (blocker, A6 false) · S13, AC-4:** hermetic e2e runs only `pnpm db:seed` (`scripts/e2e.sh:143`), which seeds PR #482 only; #483 is in `seed-severity-demo.ts`. Flow 14 does not open #483; AC-4 is covered by the `BriefSummaryCard` unit test (user decision). plan-verifier marks AC-4 e2e as not planned, not as a gap.
- **X2 (blocker) · S5/S6, AC-37:** no step built `changedRanges`. S5 adds `buildChangedRanges(files: {path, patch}[]) → Map<path, Range[]>` using reviewer-core `newSideRanges`; S6 builds it from `listFiles` and passes it, with `callerLines`/`callerFiles` from the blast result, to `validateGeneration`. Test: a focus line on an old-side-only line is dropped.
- **X3 · S6, AC-28:** `service.requirePull(ws, prId)` throws `NotFoundError` when `findPull` returns null; both GET and POST call it first (404 for another workspace's PR). `.it` asserts 404 on both.
- **X4 · S6, AC-45:** the log line carries exactly the AC-45 fields (prId, provider, model, tokens in/out, cost, attempts, duration, `inputs` as `{kind, status}`, `dropped`); the unit test asserts these keys are present and that no prompt/summary/reason text is.
- **X5 · S6, AC-41:** store `model = result.model || resolved.model` and `provider` from `resolveFeatureModel`.
- **X6 · S2/S3:** one deadline only. When `req.signal` is set, the server adapters skip their own `withTimeout` for that call and stop retrying once aborted; `generateBrief`'s 60 s abort is the bound. An abort is never retried (A2 becomes a test in `llm-signal.test.ts`).
- **X7 · S2/S5, D1:** `fitBriefFacts` returns per-kind token counts; `mergeCuts` writes them to `inputs[i].tokens`.
- **X8 · S11, AC-20:** `diffFileHref(search, path)` keeps other query params and sets `tab=diff&file=<path>`; helper test covers it.
- **X9 · S5:** `normalisePath` is applied to every model path (risk refs and focus files) before set lookup; tests for `./a.ts`, `/a.ts:10-12`.
- **X10 · S7:** `seedPrBrief` paths must be among PR #482's seeded `pr_files`; the seed throws if not.
Rejected: per-call `OpenRouterProvider({maxRetries: 0})` (X6 covers the bound; transport retries stay inside the deadline); i18n key for the "PR brief" label (already `brief.intent.sectionLabel`); explicit `ApiError` unwrapping (the client `api` helper already throws `Error`).
