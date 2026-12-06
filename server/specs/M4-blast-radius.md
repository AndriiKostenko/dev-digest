# M4 — Blast Radius (server + client + mcp: spec)

Status: spec 2026-12-06, branch `feat/blast-radius` · one spec for all three modules
(client: [client/specs/README.md](../../client/specs/README.md) points here; mcp: [mcp/specs/M4-mcp.md](../../mcp/specs/M4-mcp.md) D8 stub).

## Background
A reviewer reads the diff but cannot see what else in the repo the change can affect. Blast Radius answers
"what else can this diff touch?" from data `repo-intel` already indexed at clone time. The feature analyses
nothing again and never calls a model: it reads `repoIntel.getBlastRadius(repoId, changedFiles)` and shows it.

## Requirements (P1, block acceptance)
- **R1** The PR page Overview tab has a **Blast radius** block.
- **R2** A summary row on top: number of changed symbols, callers, endpoints and crons affected.
- **R3** Under each changed symbol: its callers as `file:line`, and under them the endpoints (and crons) that depend
  on that symbol.
- **R4** On a test PR that changes a shared helper, the map shows ≥2 real callers and ≥1 HTTP endpoint.
- **R5** Clicking `file:line` opens exactly that line on GitHub (caller files are outside the PR diff).
- **R6** No callers at all → a clear text instead of an empty block. Index incomplete → a separate marker with the
  reason.
- **R7** `devdigest-mcp` `get_blast_radius` works instead of the lab stub and returns the same map as the UI block
  (it calls the same route). `readOnlyHint: true`.

P2/P3 (not in this scope): Graph view, "Prior PRs touching these files".

## Decisions
- **D1 Route.** `GET /pulls/:id/blast` (workspace-scoped like `/pulls/:id/smart-diff`; unknown PR → 404). New module
  `server/src/modules/blast/` with the same onion layout as `smart-diff/`. It reads the PR's changed files
  (`pr_files` paths), calls `repoIntel.getBlastRadius(repoId, changedFiles)` exactly once and maps the result.
  No LLM, no reparse, no extra limits (`MAX_CALLERS_PER_SYMBOL`, `BFS_DEPTH` stay in the facade).
- **D2 Contract.** `BlastRadius` in both `vendor/shared/contracts/brief.ts` copies (kept byte-identical) gains
  `degraded: z.boolean()` and `degraded_reason: BlastDegradedReason.nullable()`, where
  `BlastDegradedReason = z.enum(['flag_off','index_failed','index_partial','repo_too_large','no_data'])`.
  Required, not optional: nothing produces `PrBrief` today, so no producer breaks.
- **D3 Mapping (pure domain function).**
  - `changed_symbols` = facade `changedSymbols` → `{ name, file, kind }`, facade order.
  - `downstream` = flat `callers` grouped by `viaSymbol`; one entry per symbol that has ≥1 caller, in the order of
    the first `changed_symbols` entry with that name; callers keep facade order (rank desc):
    `{ name: row.symbol, file: row.file, line: row.line }`.
  - `endpoints_affected` / `crons_affected` of a group = sorted unique union of `factsByFile[caller.file]` over the
    group's caller files. When `factsByFile` is absent (ripgrep fallback, always degraded) they are `[]`: the flat
    `impactedEndpoints` cannot be attributed to a symbol.
  - `summary` = a plain string built from numbers, e.g. `2 symbols · 14 callers · 3 endpoints · 1 cron`
    (callers = Σ group callers; endpoints/crons = unique across groups).
- **D4 Honest degradation.** `degraded = facade.degraded ?? false`, `degraded_reason = facade.reason ?? null`.
  The persistent path returns `degraded: false` even for a `partial` index, so the service also reads
  `repoIntel.getIndexState(repoId)` (ready data, no analysis): status `partial` with a non-degraded result →
  `degraded: true, degraded_reason: 'index_partial'`.
- **D5 UI.** `BlastRadiusCard` next to the Intent card on the Overview tab (two-column grid, stacked on narrow
  screens; route-owned `OverviewTab/_components/BlastRadiusCard/`). Section label "BLAST RADIUS" (icon `Workflow`)
  above the card like the Intent label, so both cards align. Inline stat row `<icon> **N** label` with plural labels
  (symbols · callers · endpoints · crons) computed from the response, then a tree: one collapsible row per downstream
  symbol with "N callers" (expanded row highlighted), the caller rows `file:line` on a tree guide as links
  (`githubBlobUrl(repo.full_name, pr.head_sha, file, line)`, new tab, `rel="noopener noreferrer"`; caller name in
  the tooltip, as in the Tree design), then endpoint chips and cron chips. First symbol expanded. Graph toggle and
  Prior PRs are P2 (not built).
  States: loading, error, degraded marker with a human-readable reason (separate from the content, shown together
  with whatever data came back), `noDownstream` text when `downstream` is empty.
- **D6 Hook.** `useBlastRadius(prId)` in `client/src/lib/hooks/blast.ts` with a `blastKeys` factory, same pattern
  as `hooks/smart-diff.ts`. Strings in `client/messages/en/blast.json` (existing keys reused, new keys added there).
- **D7 MCP.** `get_blast_radius({ repo, pr })` resolves the PR like the other PR-scoped tools, calls `GET /pulls/:id`
  first (it syncs the PR's `pr_files` from GitHub, as opening the PR page does; `poll`/`by-number` don't), then
  `GET /pulls/:id/blast` and returns the route body fields unchanged as structured content (with an `outputSchema`),
  plus `repo`, `pr`, `data_notice` and an optional `hint` (the `get_findings` shape). The text block stays the
  compact JSON of `structuredContent` (mcp convention); the body's `summary` is the short rendering.
  `readOnlyHint: true`, `openWorldHint: false`. File paths and symbol names are repo content → a data notice that
  names repository code (`REPO_DATA_NOTICE`), not the findings notice of `get_findings`. The mcp API schema mirrors the contract (Zod 4) and is covered by the existing drift test.

## Known limitations (facade behaviour, not changed here)
- The persistent path caps the **total** caller list at `MAX_CALLERS_PER_SYMBOL` (`callers.slice(0, 20)` in
  `repo-intel/service.ts`), not per symbol.
- `viaSymbol` is a name: two changed symbols with the same name in different files share one group.
- The index is built for the repo's last indexed SHA, not the PR head; lines may drift until a resync.
- `flag_off` is never produced: with `repoIntelEnabled` off the facade falls to the ripgrep path and reports
  `no_data`. Passed through as is.
- The ripgrep fallback has no caller cap. The web UI shows the whole map; the mcp tool caps its response at 40k chars
  (`fitBlastBudget`, see [mcp/specs/M4-mcp.md](../../mcp/specs/M4-mcp.md) §5) and marks cut lists in `truncated`.
- `file_facts` also extracts "endpoints" from test files (e.g. `GET /pulls/${pr.id}/intent` from an `app.inject` URL
  in `*.it.test.ts`), and test files count as callers. Passed through as is (D1: no re-analysis); filtering belongs
  in the repo-intel extractor.
- `pr_files` are synced only when the PR detail (`GET /pulls/:id`) is opened, not by `poll`/`by-number`; the UI
  opens it before the card renders, and the mcp tool calls it first (D7).

## Test plan (minimum)
- server unit: mapping (grouping, order, facts attribution, dedupe, ripgrep fallback, summary, degraded passthrough,
  partial index).
- server route test: 200 shape against the response schema, 404 for an unknown PR.
- client: card states (loading/error/degraded/no callers/data) and the GitHub link href.
- mcp: tool calls the route and returns the body; stub text gone.
- Manual: PR changing `server/src/modules/reviews/helpers.ts` or `client/src/components/diff-viewer/helpers.ts`
  shows ≥2 callers and ≥1 endpoint (R4).

## Development plan
Approved 2026-12-06 (planner). `.../` = `client/src/app/repos/[repoId]/pulls/[number]/_components/OverviewTab/_components/`.

### Constraints
- Server rings for `server/src/modules/blast/`: `domain.ts` Domain (pure, only `@devdigest/shared` types; must NOT
  import `repo-intel/index.ts`, which re-exports service/routes — declare local structural input types);
  `ports.ts`/`service.ts` Application (no Container, no `src/db`); `repository.ts` Infrastructure (Drizzle);
  `routes.ts` HTTP with `params` + `response` schemas; `module.ts` Composition, the only file touching
  `container.repoIntel`. `pnpm lint:arch` with no baseline growth. No tables, no migration.
- Service returns `z.infer<typeof BlastRadius>`, never a hand-written DTO (server INSIGHTS).
- Contracts `brief.ts` and `review-api.ts` edited identically in both `vendor/shared` copies.
- Client: `import type` only from `@devdigest/shared`; data only via `@/lib/hooks/blast` (key factory, not in barrel);
  strings only in `messages/en/blast.json`; CSS variables only (`--accent-bg`, `--accent-text`, `--warn`,
  `--warn-bg`, `--text-muted`). Icons from `@devdigest/ui`: `Code`, `CornerDownRight`, `Globe`, `Clock`,
  `ChevronRight`, `ChevronDown`, `Zap`. `MonoLink` with `href` renders `target="_blank" rel="noopener noreferrer"`;
  `Badge` takes `icon`; `Chip` is a button — not for static chips.
- MCP: Zod 4 boundary schema, no `server/src` import; text block = `JSON.stringify(structuredContent)` (one block,
  `expectOk`); cap the response with `fitBlastBudget` (revised 2026-12-06: `enforceBudget` cuts only
  findings/conventions).

### Skill map
| Step | Skills |
|---|---|
| S1 | onion-architecture (server copies), frontend-ui-architecture (client copies), zod |
| S2, S3 | onion-architecture |
| S4 | onion-architecture, drizzle-orm-patterns |
| S5 | onion-architecture, fastify-best-practices |
| C1 | frontend-ui-architecture, react-best-practices |
| C2 | frontend-ui-architecture, next-best-practices, react-testing-library (tests) |
| C3 | frontend-ui-architecture, react-best-practices, next-best-practices, react-testing-library (tests) |
| C4 | frontend-ui-architecture, react-best-practices, next-best-practices |
| M1 | typescript-expert |
| M2 | typescript-expert, zod |

### Steps
**S1 [contracts]** `server|client/src/vendor/shared/contracts/{brief,review-api}.ts`. In `brief.ts` add
`BlastDegradedReason = z.enum(['flag_off','index_failed','index_partial','repo_too_large','no_data'])` + type; extend
`BlastRadius` with `degraded: z.boolean()`, `degraded_reason: BlastDegradedReason.nullable()`. In `review-api.ts` add
`BlastResponse = BlastRadius` + type next to `SmartDiffResponse`. Verify: both pairs `diff` empty; server + client typecheck.

**S2 [server domain]** `server/src/modules/blast/domain.ts`, `server/test/blast-domain.test.ts`. Local type
`BlastFacadeResult` (`changedSymbols`, `callers {file,symbol,viaSymbol,line,rank}`, `impactedEndpoints`,
`factsByFile?`, `degraded?`, `reason?: BlastDegradedReason`). Export `buildBlastRadius(result, indexStatus: string | null)`:
1. `changed_symbols` in facade order.
2. `downstream` grouped by `viaSymbol`, ordered by first `changed_symbols` index of that name; names not in
   `changed_symbols` last, first-seen order; callers keep facade order → `{name: symbol, file, line}`.
3. Per group endpoints/crons = sorted unique union of `factsByFile[caller.file]`; `[]` when `factsByFile` absent.
4. `degraded = result.degraded ?? false`, `degraded_reason = result.reason ?? null`; not degraded and
   `indexStatus === 'partial'` → `true` / `'index_partial'`.
5. `summary` via exported `blastSummary(counts)`, e.g. `2 symbols · 14 callers · 3 endpoints · 1 cron` (singular at 1;
   callers = Σ, endpoints/crons unique across groups).
Tests: grouping/order, orphan viaSymbol, facts attribution, dedupe/sort, ripgrep fallback (`[]` despite non-empty
`impactedEndpoints`), plurals, degraded passthrough (keeps facade reason even with partial), partial → index_partial,
full → not degraded, empty input.

**S3 [server ports + service]** `ports.ts`: `BlastRepository { findPull(ws, prId): Promise<{id; repoId} | null>;
listFilePaths(ws, prId): Promise<string[]> }`, `BlastIndex { getBlastRadius(repoId, files): Promise<BlastFacadeResult>;
getIndexState(repoId): Promise<{ status: string }> }`. `BlastService({ repo, index }).get(ws, prId)`: null pull →
`NotFoundError('Pull request not found')`; `listFilePaths`; `getBlastRadius` exactly once; `getIndexState` only when
the result is not degraded; return `buildBlastRadius`. Test `server/test/blast-service.test.ts` with fakes: 404 and
no facade call, one call with repoId + paths, index state skipped when degraded, partial → index_partial.

**S4 [server repository]** `repository.ts`: `DrizzleBlastRepository implements BlastRepository` on `DbOrTx`;
`findPull` selects `{id, repoId}` from `t.pullRequests` by `workspaceId` + `id`; `listFilePaths` selects
`t.prFiles.path` inner-joined to `t.pullRequests`, scoped by `workspaceId` + `prId` (as `DrizzleSmartDiffRepository.listFiles`).

**S5 [server route + composition]** `module.ts`: `makeBlastModule(container)` →
`new BlastService({ repo: new DrizzleBlastRepository(container.db), index: container.repoIntel })`. `routes.ts`:
`GET /pulls/:id/blast`, `schema: { params: IdParams, response: { 200: BlastResponse } }`, handler `getContext` →
`service.get` (copy of `smart-diff/routes.ts`). `index.ts` exports `type BlastService`; register in
`server/src/modules/index.ts`. Test `server/test/blast.it.test.ts` (setup as `smart-diff.it.test.ts`,
`overrides.repoIntel` fake, `secrets: new MockSecretsProvider({})`): 200 body parses with `BlastResponse`; fake got
repoId + `pr_files` paths; partial → `index_partial`; unknown uuid → 404.

**C1 [client hook]** `client/src/lib/hooks/blast.ts`: `blastKeys = { all: ["blast"], pr: (prId) => [...all, "pr", prId] }`;
`useBlastRadius(prId)` = `useQuery` on `api.get<BlastResponse>(`/pulls/${prId}/blast`)`, `enabled: !!prId`.

**C2 [client strings + helpers]** `blast.json` keep keys, add `sectionLabel`, `summaryLabel`, `loadError`, `degraded.title`,
`degraded.reason.{flag_off,index_failed,index_partial,repo_too_large,no_data}`, `expand`, `collapse`, `endpoints`,
`crons`; `callerCount` and `stat.*` become ICU plurals (same keys). Revised 2026-12-06 with the D5 redesign: no
`title` key (the card has no title row; the section label names it); the existing `graph.*`/`view.*` keys stay for
the P2 Graph view. `.../BlastRadiusCard/helpers.ts`: `blastStats(blast)` →
`{symbols, callers (Σ), endpoints (unique), crons (unique)}`; `callerHref(repoFullName, headSha, file, line)` →
`githubBlobUrl(...)` or `null` when repo is null. Tests in `helpers.test.ts` (e.g.
`callerHref("acme/web","abc","src/api/public/index.ts",23)` = `https://github.com/acme/web/blob/abc/src/api/public/index.ts#L23`).

**C3 [client card]** `.../BlastRadiusCard/{BlastRadiusCard.tsx,index.ts,styles.ts,BlastRadiusCard.test.tsx}`,
`_components/SymbolRow/{SymbolRow.tsx,index.ts,styles.ts}`. Props `{ prId; repoFullName: string | null; headSha: string }`.
States: pending → `Skeleton` `role="status"`; no data → `ErrorState title={t("loadError")} onRetry` (IntentCard
pattern); degraded → `role="note"` marker with `degraded.reason.<reason>` above whatever data came back; empty
`downstream` → `noDownstream` with `count = changed_symbols.length`. Data: title, stat row from `blastStats` with icons
`Code`/`CornerDownRight`/`Globe`/`Clock` and `stat.*` labels; one `SymbolRow` per group: button with `aria-expanded`,
chevron, `<Code/> name()`, `callerCount` right; expanded: callers `CornerDownRight` + `MonoLink href` `file:line`, caller
name right-aligned muted (plain mono text if href null); then endpoint `Badge`s (`icon="Globe"`, accent) and cron
`Badge`s (`icon="Clock"`, warn). Expansion `useState<Set<string>>` seeded with the first symbol. Test with
`vi.mock("@/lib/hooks/blast")`: loading, error + retry → refetch, degraded with data, no callers, stats, first row
expanded / second collapsed + toggle, link href/target/rel, chips.

**C4 [client wiring]** `OverviewTab.tsx`: props gain `repoFullName: string | null`, `headSha: string`; after the
Intent section add `<section><SectionLabel icon="Zap">…sectionLabel</SectionLabel><BlastRadiusCard …/></section>`.
`pulls/[number]/page.tsx`: pass `repoFullName={repoFullName} headSha={pr.head_sha}`.

**M1 [mcp schema + client]** `mcp/src/api/schemas.ts` (`zod/v4`): `BlastDegradedReason`, `ChangedSymbol`,
`BlastCaller`, `DownstreamImpact`, `BlastRadius`. `mcp/src/api/client.ts`: `getBlastRadius(prId, opts?)` →
`request('GET', `/pulls/${seg(prId)}/blast`, BlastRadius, undefined, opts)`. `mcp/test/api-drift.test.ts`: add
`Shared.BlastRadius` ↔ `Local.BlastRadius` and `BlastDegradedReason`. Verify `cd mcp && npm run typecheck`.

**M2 [mcp tool]** `output-schemas.ts`: `GetBlastRadiusOutput = { repo, pr, changed_symbols, downstream, summary,
degraded, degraded_reason, data_notice, hint? }`. `registerGetBlastRadius(server, deps)`: title "Get DevDigest blast
radius", `readOnlyHint: true`, `openWorldHint: false`; `resolveRepo` → `resolvePr` → `prScoped(deps, scope, () =>
deps.api.getBlastRadius(pull.id))` → spread body + `repo`, `pr`, `data_notice: REPO_DATA_NOTICE`; `hint` when degraded
or `downstream` empty; `toolResult(fitBlastBudget(out))` (revised 2026-12-06, see D7 and mcp spec §5). Description (≤450 chars, verbatim in `mcp/specs/M4-mcp.md`):
"Show what a pull request's changes can affect, from DevDigest's repo index: changed symbols, their callers
(file:line), and the HTTP endpoints and cron jobs behind those callers. Read-only, no LLM cost. degraded=true means
the index is incomplete; degraded_reason says why." `server.ts` passes `deps` (optional `SERVER_INSTRUCTIONS` clause
≤600 chars, kept in sync with spec + `SPEC_INSTRUCTIONS`). Tests: `tools.test.ts` SPEC entry, drop stub exception in
the outputSchema test, replace stub describe with happy path (one `GET /pulls/${PR_ID}/blast`, `expectOk`, body =
fixture + repo/pr/notice), 404 → E4 wording, unknown repo; route in `test/helpers/fake-api.ts` `defaultRoutes()`;
fixture `mcp/test/fixtures/blast.json`; `stdio.smoke.test.ts` keeps `isError` (API down), rename `stub` var. Docs:
`mcp/specs/M4-mcp.md` (§5 get_blast_radius, R1 "(stub)", D8 note), `mcp/README.md`. Acceptance:
`grep -rn "not implemented" mcp/src` empty; `npm test` green.

### Test plan
- server: `cd server && pnpm typecheck && pnpm lint:arch && pnpm exec vitest run --exclude '**/*.it.test.ts'`, then
  `pnpm exec vitest run test/blast.it.test.ts` (Docker; under OrbStack set `DOCKER_HOST`, check 0 skipped).
- client: `cd client && pnpm typecheck && pnpm test`.
- mcp: `cd mcp && npm run typecheck && npm test`.
- Manual R4/R5 as in "Test plan (minimum)" above.

### Out of scope
Graph view, Prior PRs, a `PrBrief` producer, facade changes (caps, name grouping, index SHA), e2e journey, query
invalidation on resync.
