## Development Plan — Onboarding Generator (repository tour)
Spec: `docs/specs/SPEC-03-onboarding-generator.md` (approved, 0 `[NEEDS CLARIFICATION]`) · Branch `feat/spec-03-onboarding-generator` @ `b176c80` · Modules: server, client, e2e
**Goal:** A read-only tour for each repository at `/repos/:repoId/onboarding`. Deterministic facts come from the repo-intel facade and the clone root. Exactly one structured LLM call turns the facts into five sections. When the index is degraded or the call fails, the page shows the deterministic skeleton with an honest status.
**Scope:** In: AC-1…AC-73, NFR-1…NFR-6 · Out: reviewer-core, mcp, the indexer (`repo-intel/pipeline/**`), any DB schema change. Architecture and security review are done by separate agents.

### AC coverage
| AC | Steps | Verify | Tests (Test plan) |
|---|---|---|---|
| AC-1 | S7 | unit | `client/src/components/app-shell/helpers.test.ts` |
| AC-2 | S7, S9, S11 | unit, e2e | `OnboardingTourView.test.tsx`, flow `13-onboarding-tour` |
| AC-3, AC-4 | S7 | unit | `app-shell/helpers.test.ts` |
| AC-5, AC-6, AC-7 | S9 | unit | `TourHeader.test.tsx`, `OnThisPage.test.tsx` |
| AC-8 | S9, S11 | e2e | flow `13-onboarding-tour` |
| AC-9 | S9 | manual | manual scroll-spy check |
| AC-10, AC-11 | S9 | unit | `SectionCard.test.tsx` |
| AC-12, AC-13, AC-14, AC-15 | S5, S6 | integration | `server/test/onboarding.it.test.ts` |
| AC-16 | S8, S9 | unit | `TourHeader.test.tsx` |
| AC-17 | S5, S6 | integration | `onboarding-service.test.ts`, `onboarding.it.test.ts` |
| AC-18 | S5 | unit | `onboarding-service.test.ts` |
| AC-19 | S4 | unit | `onboarding-domain.test.ts` |
| AC-20, AC-21 | S5, S6 | integration | `onboarding-service.test.ts` (gated LLM), `onboarding.it.test.ts` |
| AC-22 | S9 | unit | `TourHeader.test.tsx` |
| AC-23 | S5, S6 | integration | `onboarding.it.test.ts` |
| AC-24 | S5, S9 | unit | `onboarding-service.test.ts`, `OnboardingTourView.test.tsx` |
| AC-25, AC-26, AC-28 | S5, S6 | integration | `onboarding.it.test.ts` (captured log) |
| AC-27 | S5 | unit | `onboarding-service.test.ts` |
| AC-29, AC-30, AC-31, AC-32, AC-34 | S4 | unit | `onboarding-domain.test.ts` |
| AC-33 | S2, S4, S6 | integration | `onboarding.it.test.ts` (`repoIntelEnabled: false`) |
| AC-35, AC-36, AC-37, AC-38 | S9 | unit | `TourHeader.test.tsx`, `StatusBanner.test.tsx`, `OnboardingTourView.test.tsx` |
| AC-39, AC-40, AC-41, AC-42, AC-44 | S8, S9 | unit | `CloneStatusCard.test.tsx`, `OnboardingTourView.test.tsx`, `lib/hooks/onboarding.test.tsx` |
| AC-43 | S5, S6 | integration | `onboarding.it.test.ts` |
| AC-45, AC-46 | S4, S10 | unit | `onboarding-domain.test.ts`, `ArchitectureSection.test.tsx` |
| AC-47, AC-48, AC-49 | S10 | unit | `ArchitectureSection.test.tsx` |
| AC-50, AC-51, AC-52, AC-53 | S4, S10 | unit | `onboarding-domain.test.ts`, `CriticalPathsSection.test.tsx` |
| AC-54, AC-55, AC-56, AC-57 | S4, S10 | unit | `onboarding-domain.test.ts`, `RunStepsSection.test.tsx` |
| AC-58, AC-59 | S2, S4 | unit | `onboarding-domain.test.ts` |
| AC-60, AC-61, AC-62 | S4, S10 | unit | `ReadingPathSection.test.tsx`, `onboarding-domain.test.ts` |
| AC-63, AC-64 | S4, S10 | unit | `onboarding-domain.test.ts`, `FirstTasksSection.test.tsx` |
| AC-65, AC-66, AC-72, AC-73 | S4 | unit | `onboarding-domain.test.ts` |
| AC-67, AC-68, AC-70, AC-71 | S9 | unit | `TourHeader.test.tsx`, `StatusBanner.test.tsx`, `OnboardingTourView.test.tsx` |
| AC-69 | S6 | integration | `onboarding.it.test.ts` |
| NFR-1 | S2, S6 | integration | `onboarding.it.test.ts` (5,000 ranked files, GET < 500 ms) |
| NFR-2 | S5, S6 | integration | same tests as AC-17 and AC-26 |
| NFR-3 | S4, S5 | unit | same tests as AC-18 and AC-19 |
| NFR-4 | S9, S10 | unit, manual | role/name checks in `SectionCard`, `RunStepsSection`, `CriticalPathsSection` tests + manual screen-reader check |
| NFR-5 | S5 | integration | same tests as AC-25…AC-28 |
| NFR-6 | S5, S6, S10 | integration, unit | AC-14 tests + `ArchitectureSection.test.tsx` (`<script>` in prose not rendered as HTML) |

### Context used
- `server/INSIGHTS.md`:
  - RepoIntel under-reports degradation (`repository.ts:218` sets `degraded` only for degraded/failed) → status is read from `status` + stats, never from `degraded` (AC-30).
  - LLM limits belong in code, not in the Zod schema (`conventions/domain.ts:80`) → output schema has types only; caps applied in `groundDraft`.
  - Single-flight needs one instance per Container (`intent/module.ts:17`) → WeakMap.
  - A POST with no payload arrives as `null` → no body schema.
  - `.it` tests use `MockSecretsProvider({})`; gated LLM mock pattern.
- Root `INSIGHTS.md`:
  - Agents cannot run `db:migrate`. No migration is needed: the `onboarding` table (`server/src/db/schema/context.ts:120`) already has `repo_id` PK, `json jsonb`, `generated_at timestamptz`; the commit SHA goes inside `json` (D3).
  - Contract drift → S1 edits both copies.
  - `maxTokens` must be set explicitly (AC-18).
- `client/INSIGHTS.md`: client may only `import type` from `@devdigest/shared`; failed mutations already toast via the global `MutationCache`; refresh only enqueues; `vi.mock` by alias; tests use `fireEvent` (`user-event` not installed).
- Leftovers from snapshot `587c46a` (spec D3): the `onboarding` table, `prompts/onboarding.system.md` (loaded by no module), the `onboarding` feature model (`platform.ts:46`), label `shell.json` `nav.onboarding-tour`, the `activeKeyFor` entry in `helpers.ts:20`. `getCriticalPaths` (`repo-intel/service.ts:663`) stays unused (D3).

### Constraints (architectural invariants)
- **Ownership**
  - repo-intel owns index reads, rank and the junk filter (`service.ts:730`).
  - New module `modules/onboarding/` owns status, grounding, limits, the prompt and the `onboarding` table.
  - New `src/adapters/clone-root/` owns filesystem reads of the clone root.
  - reviewer-core does not change; only the pure `wrapUntrusted` and the existing `LLMProvider.completeStructured` are used.
- **Rings**
  - Domain: `onboarding/domain.ts`, `constants.ts` — import only zod, `@devdigest/shared` types, `@devdigest/reviewer-core`, `./constants`.
  - Application: `ports.ts`, `service.ts`.
  - Infrastructure: `repository.ts`, `adapters/clone-root/index.ts`.
  - HTTP: `routes.ts`. Composition: `module.ts`.
- **Must NOT import**
  - `service.ts` / `ports.ts`: never `src/db`, drizzle, fastify, `platform/container`, `platform/prompts`, concrete adapters (`import type { CloneRootReader }` allowed) or any repo-intel file.
  - onboarding never imports repo-intel; it declares a narrow `OnboardingIndexReader` port and `module.ts` passes `container.repoIntel` (same as `conventions/ports.ts` `ConventionSampler`).
  - `routes.ts` imports no repository and no db.
  - `adapters/clone-root` never imports `src/modules`.
  - Nothing under `repo-intel/pipeline/` changes. The `lint:arch` baseline must not grow.
- **Client**: thin page rendering a view from `_components/`; data only through `lib/hooks/onboarding.ts` with a key factory; every string in `messages/en/onboarding.json`; UI from `@devdigest/ui`, `@/components/mermaid-diagram`, `@/lib/github-urls`.
- **Schema**: no change → no `db:generate`, no `db:migrate`.

### Skill map
| Step | Files | Skills the implementer must load |
|---|---|---|
| S1 | `{server,client}/src/vendor/shared/contracts/knowledge.ts` | zod, onion-architecture (server copy), frontend-ui-architecture (client copy) |
| S2 | `repo-intel/{types,service}.ts` | onion-architecture |
| S2 | `repo-intel/repository.ts` | onion-architecture, drizzle-orm-patterns |
| S3 | `adapters/clone-root/index.ts`, `adapters/mocks.ts` | onion-architecture |
| S3 | `platform/errors.ts` | onion-architecture, fastify-best-practices |
| S4 | `onboarding/{constants,domain}.ts` | onion-architecture, zod |
| S5 | `onboarding/{ports,service,module,index}.ts` | onion-architecture |
| S5 | `onboarding/repository.ts` | onion-architecture, drizzle-orm-patterns |
| S6 | `onboarding/routes.ts` | onion-architecture, fastify-best-practices |
| S6 | `modules/index.ts` | onion-architecture |
| S7 | `vendor/ui/nav.ts`, `app-shell/helpers.ts` | frontend-ui-architecture |
| S8 | `lib/hooks/onboarding.ts` | frontend-ui-architecture, react-best-practices |
| S9, S10 | `app/repos/[repoId]/onboarding/**/*.tsx` | frontend-ui-architecture, react-best-practices, next-best-practices |
| S9, S10 | `app/repos/[repoId]/onboarding/**/*.ts` | frontend-ui-architecture, next-best-practices |
| S11 | `e2e/specs/13-onboarding-tour.flow.json` | none |
| Tests (test-writer) | `server/test/*`, `**/*.test.ts(x)` | vitest skills of the module + react-testing-library (client) |

### Steps

**S1 [contracts] Replace the onboarding contracts in both `vendor/shared` copies** · Depends on: —
- Files: modify `server/src/vendor/shared/contracts/knowledge.ts` · modify `client/src/vendor/shared/contracts/knowledge.ts` · modify `server/src/vendor/shared/index.ts:7` and the client copy (doc comment) · test-writer later updates `server/test/contracts.test.ts:18,154-164` (old `Onboarding` parse)
- Covers: AC-12, AC-15, AC-29, AC-35, AC-38, AC-68
- Change: grep both packages for consumers of `Onboarding`, `OnboardingSection`, `OnboardingLink`, then remove them. Add, each with a `z.infer` type:
  - `OnboardingTourStatus`: `complete | partial | skeleton | unavailable`.
  - `OnboardingReason`: `index_not_full | bounded | no_supported_files | index_disabled | not_indexed`.
  - `OnboardingCoverage`: `{ indexed_files, js_ts_files | null, bounded | null, index_status }`.
  - `OnboardingTour`: `{ status, reasons[], coverage, indexed_commit | null, generated_at | null, dropped_items, sections }` where
    - `sections.architecture`: `{ stack: { languages, frameworks, package_manager | null, services }, folders: [{ path, files }], prose | null, diagram | null }`
    - `sections.critical_paths`: `[{ path, importers, reason | null }]`
    - `sections.run_steps`: `[{ command, note | null }]`
    - `sections.reading_path`: `[{ path, importers, reason | null }]`
    - `sections.first_tasks`: `[{ title, description, paths[] }]`
  - `OnboardingState`: `{ clone: 'ready' | 'cloning' | 'missing', stored, tour, current_indexed_commit | null }`.
- Acceptance: the two copies are byte-identical; both packages typecheck.
- Anchors: `server/src/vendor/shared/contracts/platform.ts:46` — `onboarding` feature model, unchanged; `server/src/vendor/shared/contracts/knowledge.ts` — old `Onboarding*` exports (*Assumption*: locate by grep).
- Verify: `diff server/src/vendor/shared/contracts/knowledge.ts client/src/vendor/shared/contracts/knowledge.ts` + `node .claude/agents/scripts/verify.mjs server --related server/src/vendor/shared/contracts/knowledge.ts` + `node .claude/agents/scripts/verify.mjs client --related client/src/vendor/shared/contracts/knowledge.ts`

**S2 [server] Repo-intel facade: index coverage and ranked files (D5, D6)** · Depends on: —
- Files: modify `server/src/modules/repo-intel/{types,service,repository}.ts`
- Covers: AC-31, AC-33, AC-35, AC-50, AC-52, AC-58, AC-61, NFR-1
- Change: add to the `RepoIntel` interface and implement in `RepoIntelService`:
  - `getIndexCoverage(repoId)` → `{ enabled, status, lastIndexedSha, filesIndexed, totalCandidates | null, bounded | null }`. `enabled` = `config.repoIntelEnabled`. Counts from new repository method `getIndexCounts(repoId)` (reads `stats.totalCandidates`, `stats.bounded`); when stats lack them (an incremental pass rewrote them), recount with a read-only `walkClone` (user answer A3).
  - `getRankedFiles(repoId)` → `{ path, rank, importers, excluded }[]` sorted by rank desc; `importers` from a new grouped count on `file_edges` (`countImporters`); `excluded` = `isJunkPath`; `[]` when the flag is off.
- Acceptance: flag off → `enabled: false`, ranked list `[]`. A bounded stats row reports `bounded > 0` and `totalCandidates`. `pipeline/` untouched.
- Anchors: `repo-intel/types.ts:137` (`RepoIntel`); `service.ts:189` (`getIndexState` ignores the flag); `service.ts:639` (`getTopFilesByRank` pattern); `service.ts:730` (`isJunkPath`); `repository.ts:205` (`tryGetIndexState`); `repository.ts:449` (`getRankedPaths`); `repository.ts:534` (`getFileFacts`).
- Verify: `node .claude/agents/scripts/verify.mjs server --related server/src/modules/repo-intel/service.ts server/src/modules/repo-intel/repository.ts server/src/modules/repo-intel/types.ts` + `cd server && pnpm lint:arch`

**S3 [server] Clone-root adapter and `clone_missing` → 409** · Depends on: —
- Files: create `server/src/adapters/clone-root/index.ts` (port `CloneRootReader` + `FsCloneRoot`) · modify `server/src/adapters/mocks.ts` (`MockCloneRoot`) · modify `server/src/platform/errors.ts`
- Covers: AC-43, AC-45, AC-65, NFR-6
- Change: `exists(root)`; `listRoot(root)` → `{ name, dir }[]`, does not follow symlinks; `read(root, name, maxBytes)` via `readContainedFile`; add `clone_missing: 409` to `STATUS_BY_CODE`.
- Acceptance: a symlink at the clone root is neither listed nor read; `httpStatusOf(new AppError('clone_missing', …))` = 409.
- Anchors: `platform/errors.ts:48`; `adapters/mocks.ts:394` (`MockDocumentSource` pattern); `adapters/documents/index.ts:60` (`FsDocumentSource` symlink handling).
- Verify: `node .claude/agents/scripts/verify.mjs server --related server/src/adapters/clone-root/index.ts server/src/adapters/mocks.ts server/src/platform/errors.ts`

**S4 [server] Onboarding domain: facts, status, budget, grounding, limits** · Depends on: S1
- Files: create `server/src/modules/onboarding/constants.ts` · create `server/src/modules/onboarding/domain.ts`
- Covers: AC-19, AC-29…AC-34, AC-45, AC-46, AC-50, AC-52, AC-54, AC-55, AC-57, AC-58, AC-59, AC-61, AC-62, AC-63, AC-65, AC-66, AC-72, AC-73, NFR-3
- Change (pure functions):
  - `detectStack` over the AC-45 manifest set.
  - `buildRunSteps`: install with detected package manager, copy `.env.example`, start compose services, run the dev script; command and note stored separately.
  - `topFolders`.
  - `pickCritical(ranked, 8)`, `pickReadingPath(ranked, 10)`: skip `excluded`, keep rank order, `reason: null`, `importers`.
  - `deriveStatus(coverage, llm: 'ok' | 'none' | 'failed')`: `failed` → `unavailable`; `none` → `skeleton`; `ok` → `complete` with no reasons, else `partial`. Reasons: status not `full`, `bounded > 0`, 0 indexed files, flag off, not indexed. Never reads `degraded`.
  - `fitFactsToBudget(facts, count, 12_000)`: drop facts of the lowest-ranked files first.
  - `buildPrompt(systemTemplate, facts)`: repository content wrapped with `wrapUntrusted`.
  - `OnboardingDraft`: LLM output schema, types only.
  - `groundDraft`: reading path keeps rank order and membership; reasons attached only to skeleton paths; unknown paths and dependent items dropped and counted; run steps naming a missing script dropped and counted; first tasks with no indexed path dropped and counted; prose ≤ 1,200 chars, one-line fields ≤ 140; lists cut to 8 / 10 / 5.
  - Constants: `MAX_TOKENS = 4000`, `TIMEOUT_MS = 180_000`, `FACT_BUDGET = 12_000`, `SCHEMA_NAME`.
- Acceptance: typechecks; behaviour per covered ACs (tests by test-writer).
- Anchors: `conventions/domain.ts:80` (types-only output schema); `conventions/domain.ts:159` (prompt builder).
- Verify: `node .claude/agents/scripts/verify.mjs server --related server/src/modules/onboarding/domain.ts server/src/modules/onboarding/constants.ts`

**S5 [server] Onboarding application, repository and composition** · Depends on: S2, S3, S4
- Files: create `server/src/modules/onboarding/{ports,service,repository,module,index}.ts` (index: types only) · rewrite `server/src/prompts/onboarding.system.md` (five sections, no `routes_and_apis`, data inside `<untrusted>`)
- Covers: AC-12…AC-15, AC-17, AC-18, AC-20, AC-21, AC-23…AC-28, AC-43, AC-69, NFR-2, NFR-5, NFR-6
- Change:
  - Repository port: `findRepo(ws, id)`; `cloneJobActive(ws, repoId)` (a `jobs` row, kind `clone`, status `queued|running`, `payload->>'repoId'` = repo); `getTour(repoId)` parses with `OnboardingTour.safeParse`, old-format row → null; `saveTour` upserts on the PK, returns false on FK error.
  - Other ports: `OnboardingIndexReader`, `TokenCounter`, `ModelResolver`, `LlmFactory`, `SystemPrompt`, `Logger`.
  - `get`: not in workspace → 404; returns clone state, stored tour (or live skeleton), `current_indexed_commit`; no LLM call.
  - `generate`: not in workspace → 404; no clone → `clone_missing`; single-flight `Map<repoId, Promise>` cleared in `.finally`; one `completeStructured` call with `maxTokens: 4000`, `timeoutMs: 180_000`, `maxRetries: 0`, model from `resolveFeatureModel(…, 'onboarding')`; ground, then save. On failure throw `ExternalServiceError` naming provider + model, pointing to Settings → Feature Models, `details: { provider, model, tour: <skeleton, status 'unavailable'> }`; stored row unchanged.
  - Log line in `finally`: `log.info({ repoId, provider, model, llmCalls, tokensIn, tokensOut, costUsd, durationMs, tourStatus, droppedItems }, 'onboarding generated')`; `costUsd` passed through (never `?? 0`); token fields null on failure.
  - `module.ts`: `WeakMap<Container, OnboardingService>`; wires `container.repoIntel`, `new FsCloneRoot()`, `container.tokenizer`, `container.llm`; `loadPromptTemplate('onboarding.system.md')`.
- Acceptance: typechecks; `lint:arch` clean.
- Anchors: `conventions/service.ts:184` (log line); `conventions/service.ts:234` (model error mapping); `intent/module.ts:17` (WeakMap); `intent/service.ts:158` (join in-flight); `db/schema/context.ts:120`; `prompts/onboarding.system.md:1`.
- Verify: `node .claude/agents/scripts/verify.mjs server --related server/src/modules/onboarding/service.ts server/src/modules/onboarding/repository.ts server/src/modules/onboarding/module.ts server/src/modules/onboarding/ports.ts` + `cd server && pnpm lint:arch`

**S6 [server] Routes and registry** · Depends on: S5
- Files: create `server/src/modules/onboarding/routes.ts` · modify `server/src/modules/index.ts`
- Covers: AC-12…AC-15, AC-17, AC-20, AC-21, AC-23, AC-25, AC-26, AC-28, AC-33, AC-43, AC-69, NFR-1, NFR-6
- Change: `GET /repos/:id/onboarding` and `POST /repos/:id/onboarding/generate`; both validate `IdParams` and declare `response: { 200: OnboardingState }`; POST has no body schema; each handler calls `getContext` then one use case; register the plugin.
- Acceptance: both endpoints respond; `lint:arch` clean.
- Anchors: `conventions/routes.ts:24`; `modules/index.ts:15`, `:43`.
- Verify: `node .claude/agents/scripts/verify.mjs server --related server/src/modules/onboarding/routes.ts server/src/modules/index.ts` + `cd server && pnpm lint:arch`

**S7 [client] Sidebar entry and active key** · Depends on: —
- Files: modify `client/src/vendor/ui/nav.ts` · modify `client/src/components/app-shell/helpers.ts`
- Covers: AC-1…AC-4
- Change: item `{ key: "onboarding-tour", label: "Onboarding Tour", icon: <existing IconName>, href: "/repos/:repoId/onboarding" }` between `pulls` and `context`; `activeKeyFor` matches only `^/repos/[^/]+/onboarding(/|$)`.
- Anchors: `vendor/ui/nav.ts:25`; `app-shell/helpers.ts:20`; `messages/en/shell.json:19` (label exists).
- Verify: `node .claude/agents/scripts/verify.mjs client --related client/src/vendor/ui/nav.ts client/src/components/app-shell/helpers.ts`

**S8 [client] Data hooks and messages** · Depends on: S1
- Files: create `client/src/lib/hooks/onboarding.ts` · replace `client/messages/en/onboarding.json` (no component reads it today)
- Covers: AC-16, AC-41, AC-44
- Change: key factory `onboardingKeys`; `useOnboarding(repoId)` refetches every 5,000 ms while `clone === 'cloning'`; `useGenerateOnboarding(repoId)` POSTs and `setQueryData` on success; Resync calls `useRefreshRepo` then invalidates onboarding queries; all page strings.
- Anchors: `lib/hooks/project-context.ts:16`; `lib/hooks/core.ts:83`; `lib/api.ts:8` (`ApiError.details`).
- Verify: `node .claude/agents/scripts/verify.mjs client --related client/src/lib/hooks/onboarding.ts`

**S9 [client] Tour page shell: header, anchors, cards, status** · Depends on: S7, S8 · Runs in one implementer pass with S10 (R1 of the review): verify only after S10
- Files: create `client/src/app/repos/[repoId]/onboarding/page.tsx` · create `_components/OnboardingTourView/` (`OnboardingTourView.tsx`, `index.ts`, `helpers.ts`, `useActiveSection.ts`, `_components/{TourHeader,OnThisPage,SectionCard,StatusBanner,CloneStatusCard}/`)
- Covers: AC-2, AC-5…AC-11, AC-16, AC-22, AC-24, AC-35…AC-42, AC-44, AC-67, AC-68, AC-70, AC-71, NFR-4
- Change:
  - Header: breadcrumb `owner/name > Onboarding Tour`; "Onboarding for <name>" in accent mono; subtitle "Indexed X of Y JS/TS source files"; "Generated <relative>" with exact timestamp in `title`; "Share link" copies the page URL + toast "Link copied"; Generate/Regenerate disabled with no clone or while pending, shows "Generating…".
  - Banners: `partial` lists every reason in words; `unavailable` "Model unavailable: showing facts only" (uses `error.details.tour` when nothing is stored); error banner over the previous tour; stale notice with "Regenerate".
  - Clone cards: "Clone in progress" (polling), "Clone missing" (with "Resync").
  - Cards/navigation: collapsible cards (icon, title, chevron, `aria-expanded`); "On this page" scrolls with `scrollIntoView`, highlights via IntersectionObserver; note "Ranked by import graph; recent churn unavailable" by the reading path.
- Anchors: `app/repos/[repoId]/context/page.tsx:5`; `context/_components/ProjectContextView/useResync.ts:15`.
- Verify: together with S10 (`OnboardingTourView` imports the S10 section bodies).

**S10 [client] The five section bodies** · Depends on: S9
- Files: create `OnboardingTourView/_components/{ArchitectureSection,CriticalPathsSection,RunStepsSection,ReadingPathSection,FirstTasksSection}/`
- Covers: AC-45…AC-54, AC-56, AC-57, AC-60…AC-64, NFR-4, NFR-6
- Change:
  - Architecture: stack and folders; prose with no raw HTML, paths as chips; `MermaidDiagram`, hidden when invalid.
  - Critical paths: file icon, mono path, reason or fallback "Imported by N indexed files"; "Open" via `lib/github-urls.ts` at `indexed_commit`, new tab, `rel="noopener"`.
  - Run steps: numbered; copy button copies only the command, shows "Copied"; empty state "No run scripts found in this repository".
  - Reading path: numbered badges, same fallback reason; empty state "Reading path needs a JS/TS index" + index reason.
  - First tasks: list, or "First tasks need a generated tour" with "Generate" while `skeleton`.
- Acceptance: every icon button has an accessible name.
- Anchors: `components/mermaid-diagram/MermaidDiagram.tsx:37` (`securityLevel: "strict"`); `lib/github-urls.ts:1` (*Assumption*: exported helper name).
- Verify: `node .claude/agents/scripts/verify.mjs client --full`

**S11 [e2e] Flow 13 against the skeleton** · Depends on: S6, S10
- Files: create `e2e/specs/13-onboarding-tour.flow.json` (`06-onboarding.flow.json` unchanged)
- Covers: AC-2, AC-8
- Change: click "Onboarding Tour" in the sidebar, check URL and full-page view; click "First tasks" in "On this page", check its card scrolled into view. No LLM.
- Verify: per `e2e/CLAUDE.md` (needs the running stack; main session).

### Execution batches
| Batch | Steps | Packages | After | Parallel with |
|---|---|---|---|---|
| B1 | S1 | contracts | — | — |
| B2 | S2, S3 | server | B1 | B4 |
| B3 | S4, S5, S6 | server | B2 | B5 |
| B4 | S7, S8 | client | B1 | B2 |
| B5 | S9, S10 | client | B4 | B3 |
| B6 | S11 | e2e | B3, B5 | — |

### Test plan (written by test-writer from the spec's ACs, not from the code)
- server:
  - `test/onboarding-domain.test.ts`: AC-19, AC-29…AC-34, AC-45, AC-46, AC-50, AC-52, AC-54, AC-55, AC-57…AC-59, AC-61…AC-63, AC-65, AC-66, AC-72, AC-73. Fixtures: a draft with a fabricated path, a script the manifest does not define, a reordered reading path, too many items, over-long fields.
  - `test/onboarding-service.test.ts`: AC-17, AC-18, AC-21, AC-23, AC-24, AC-25…AC-27, AC-43 (port fakes, gated LLM).
  - `test/onboarding.it.test.ts`: AC-12…AC-15, AC-17, AC-20, AC-21, AC-23, AC-25, AC-26, AC-28, AC-33, AC-43, AC-69, NFR-1. `MockSecretsProvider({})`, `MockLLMProvider` keyed by `structuredBySchema`.
  - `test/clone-root-adapter.test.ts`; `test/repo-intel-facade-degraded.test.ts` extended.
- client: `app-shell/helpers.test.ts`, `lib/hooks/onboarding.test.tsx`, component tests per S9 and S10.
- e2e: flow 13. Manual: AC-9, NFR-4 screen-reader check.
- Commands: `node .claude/agents/scripts/verify.mjs server --full --it` (check 0 skipped) · `node .claude/agents/scripts/verify.mjs client --full`. Docker needed: yes.

### Recommendations
- R1 Repo-intel limited to index reads; manifest and root reads in a new `clone-root` adapter (accepted, A2).
- R2 Report `unavailable` as the skeleton inside the POST error `details`: AC-23 + AC-24 with one row per repo and no new persistence.
- R3 One PR (accepted, A4).
- R4 Reuse `getRankedFiles().excluded` (`isJunkPath`, `repo-intel/service.ts:713`) instead of copying the filter (D3).

### Risks & open questions
- [RISK] An incremental index rewrites `stats` without `totalCandidates`/`bounded` (`incremental.ts:247`); the walk recount (A3) can strain NFR-1 on a large clone.
- [RISK] An incremental index adds the slice count to `files_indexed` (`incremental.ts:262`), so X can exceed Y. Indexer is a Non-goal: reported, not fixed.
- [RISK] A bounded walk still writes `status: 'full'` (`full.ts:253`); `degraded` unset for `partial`; `getIndexState` ignores the flag (`service.ts:189`). Handled in S2 and S4.
- [RISK] Repo deleted during a generation → FK error on save; `saveTour` returns false, nothing stored.
- [RISK] A failed generation shows the global `MutationCache` toast and the AC-71 banner (error twice).
- [RISK] After a reload during generation "Regenerate" is enabled again; pressing it joins the running generation (AC-21), no second LLM call.
- [ASSUMPTION] No runtime code consumes the old `Onboarding*` contracts (S1 greps to confirm).
- [ASSUMPTION] A raw-HTML-blocking Markdown renderer, a relative-time helper and a suitable `IconName` exist; if not, render prose as text with path chips and pick an existing icon.
- [SPEC] AC-31…AC-33 do not say which status applies with no LLM output; plan applies AC-30's rule: `skeleton` with the same reasons.

### Notes for reviewers
- Architecture: new `RepoIntel` methods sit on a baselined service (baselined edges hide new `container.*` use — check by hand); onboarding reaches repo-intel only through the port + `container.repoIntel`; `module.ts` is the only importer of `platform/prompts` and `FsCloneRoot`; `pipeline/` untouched.
- Correctness: single-flight entry cleaned up after rejection, joined call gets the same error; log line in `finally` with `llmCalls` 0 or 1; null `costUsd` stays null; upsert vs cascade delete; old-format row = "no stored tour"; reading-path order survives the LLM step (AC-59); `dropped_items` counted correctly; polling stops once the clone exists; contract fields `clone`, `indexed_commit`, `current_indexed_commit`, `coverage` read on both sides.
- Security: repository content inside `<untrusted>`; model output checked against index and root listing, commands only from manifest scripts; no raw HTML, Mermaid strict; outbound URLs only from `github-urls.ts`; both endpoints check workspace (404); log line has no prompt text or keys; root listing never follows symlinks.

### User answers (2026-12-12)
- A1 Execution: multi-agent per the user's pipeline. Implementer runs B1 → (B2∥B4) → (B3∥B5) → B6 and writes no tests; then test-writer writes tests from the spec's ACs (Test plan above) and architecture-reviewer checks the invariants in Constraints; one fix round; plan-verifier builds the AC → task → test → commit matrix before merge.
- A2 FS reads: new `adapters/clone-root` adapter used by onboarding.
- A3 Coverage without walk counts: the facade recounts with a read-only `walkClone`.
- A4 PRs: one PR, one commit per pipeline stage.

### Cross-model review amendments (Sonnet, 2026-12-12) — these override the steps above
Verdict: approve with fixes. Claims checked in code: `contracts.test.ts:18` imports `Onboarding`; `reviewer-core/src/prompt.ts:63` `escapeLabel` is private; `isJunkPath` (`repo-intel/service.ts:730`) has no `generated` pattern; clone job payload key is `repoId` (`repos/service.ts:99`).
- R1 (blocker) S9 and S10 run as one implementer pass; verify after S10 (`client --full`).
- R2 Run commands never come from model output. `buildRunSteps` assigns each step a stable id; the LLM draft returns only `{ step_id, note }`; unknown ids are dropped and counted (AC-54/55). S10 copies only the deterministic command.
- R3 Prose rendering (NFR-6): `react-markdown` with `allowedElements` limited to p, strong, em, code, ul, ol, li (no `img`, no `a`, no raw HTML); path chips for indexed paths. Test: `![x](http://evil/?q=1)` and `[x](http://evil)` in prose render no `img`/`a`.
- R4 Coverage recount (NFR-1): the `walkClone` recount runs only in POST/generation and when no stored coverage exists; its result is memoised in memory keyed by `(repoId, lastIndexedSha)`. GET reuses the memo or the stored tour's `coverage` when the SHA matches; otherwise Y is `null` and the reason `index_not_full` is not invented. Test: incremental-style stats row (no `totalCandidates`) against a fixture clone; GET < 500 ms on the second call.
- R5 Logger: `makeOnboardingModule(container, log)` like `conventions/routes.ts`; the `onboarding generated` line is written once per generation inside the single-flight function (joined callers write nothing), so AC-26/NFR-5 hold.
- R6 Single-flight: store the promise returned by `.finally(cleanup)` and have every caller await it. Unit test: two callers, one failure → both get the same error, map empty after, a third call starts fresh.
- R7 Coverage numbers: X = `min(filesIndexed, totalCandidates)` when both are known (incremental passes over-count `files_indexed`, `incremental.ts:262`). Files skipped as too large are subtracted from Y; if any were skipped, add them to `dropped`/note, never claim more than was indexed.
- R8 Token budget (AC-19): each manifest/compose/.env.example excerpt is cut to a byte cap (`MANIFEST_MAX_BYTES = 8_192`) before counting; tokens are counted on the final prompt after `wrapUntrusted`; if the prompt still exceeds 12,000 tokens after dropping all ranked-file facts, drop folders, then manifests, and log it in `droppedItems`.
- R9 Untrusted labels: `wrapUntrusted` is called only with fixed labels (`manifest:package.json` style names from a fixed allowlist, `facts`, `tree`); repo paths never become labels.
- R10 S1 covers `server/test/contracts.test.ts` via test-writer and the `vendor/shared/index.ts` doc comment; S1 verify adds `--related server/test/contracts.test.ts`.
- R11 `getIndexCoverage` and `current_indexed_commit` map the synthetic `lastIndexedSha: ''` (`service.ts:189-200`) to `null`; the stale notice fires only when both SHAs are non-null and differ.
- R12 Server clone state gets `.it` coverage: a repo with a queued `clone` job (`payload.repoId`) → `cloning`; no job and no `clone_path` → `missing`; `clone_path` set → `ready` (AC-39/40/44 server side).
- R13 AC-58 "generated folders": `domain.ts` filters paths with segments `generated`, `__generated__`, `gen`, and `*.generated.*`, `*.d.ts`, migrations, tests, configs on top of `excluded`; tested in `onboarding-domain.test.ts`. No repo-intel change.
- R14 `getEndpointsFor` removed (no section uses endpoints).
- R15 Implementer writes no tests; `repo-intel-facade-degraded.test.ts` extension moved to test-writer.
- R16 Risk: after a reload the AC-24 `unavailable` state is gone (GET never returns it); accepted for v1. Check that the error handler passes `ExternalServiceError.details` to the client `ApiError.details`; test-writer adds a contract test for `details.tour`.
- R17 Pick `IconName` from the actual union in `@devdigest/ui` before building S7/S9.
