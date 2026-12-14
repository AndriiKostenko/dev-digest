## Blockers

1) S5/S6 · AC-37 — No place builds changed new-side line ranges for validation
- Problem: validateGeneration expects changedRanges but no step computes them from pr_files.patch; AC-37 then can’t drop focus items on old-side lines or invented lines.
- Evidence: S5 defines validateGeneration(gen, { changedRanges, callerLines, callerFiles }) but no step wires changedRanges; Inputs and provenance require hunk headers via hunkHeadersFromPatch.
- Fix: Add in S6 service (or S5 domain) a buildChangedRanges(files: {path,patch}[]) that uses reviewer-core newSideRanges(patch) to produce Map<path, Set<line>>; pass into validateGeneration.

2) S3 · AC-43 — OpenAI/Anthropic adapters don’t abort underlying HTTP calls
- Problem: withTimeout races but doesn’t cancel the SDK request; without passing a signal, the provider keeps running past 60s.
- Evidence: server/src/adapters/llm/openai.ts calls withTimeout(this.client.chat.completions.create({...}), req.timeoutMs) with no signal propagation.
- Fix: Thread req.signal through to SDK: this.client.chat.completions.create({...}, { signal: req.signal }); in the retry loop, if (req.signal?.aborted) throw new TimeoutError(...) (or stop attempts). Mirror in anthropic.ts.

3) S1 · AC-43 — StructuredRequest lacks AbortSignal
- Problem: There’s no signal field to carry the abort across layers.
- Evidence: server/src/vendor/shared/adapters.ts StructuredRequest has model, schema, messages, timeoutMs… but no signal.
- Fix: Add signal?: AbortSignal to StructuredRequest in both server and client copies; re-export and plumb through all providers.

4) S6 · AC-28 — 404 scoping not guaranteed on GET/POST when PR not in workspace
- Problem: Plan says findPull(ws, prId) but doesn’t state throwing NotFoundError; risk of returning 200 with brief:null.
- Evidence: No explicit NotFoundError flow in S6 “Repository: findPull(ws, prId)… Service get/generate…”.
- Fix: Implement requirePr(workspaceId, prId) that throws NotFoundError when repo.findPull returns null; have routes map to 404 for both GET/POST.

5) S11/S10 · AC-20/21/24 — Risk/Focus click plumbing lacks changed file list and onOpenFile
- Problem: BriefFileRef needs changedFiles and onOpenFile to choose button vs link; S11 only mentions placing RiskAreas, not passing files/handler.
- Evidence: client/src/app/.../page.tsx shows <OverviewTab prId prBody repoFullName headSha /> (no files/onOpenFile).
- Fix: In page.tsx pass files={pr.files} and onOpenFile={p => router.push(diffFileHref(...))} to OverviewTab; OverviewTab passes changedFiles, repoFullName, headSha, onOpenFile to RiskAreas and ReviewFocusCard.

6) S12 · AC-22 — DiffTab ignores file focus param
- Problem: Files changed tab can’t open a specific file because there’s no prop to carry it.
- Evidence: client/src/app/.../DiffTab/DiffTab.tsx export function DiffTab({ prId, filesCount, files, ... }) — no focusFile; rendering calls <DiffViewer files={files} ... /> with no focus.
- Fix: Add focusFile?: string to DiffTab props; keep it only if it matches files; plumb to RoleGroup(forceOpen) and DiffViewer(focusPath).

7) S12 · AC-22 — FileCard cannot focus/scroll/outline a file
- Problem: No “focused” prop or effect to scroll into view and outline.
- Evidence: client/src/components/diff-viewer/FileCard/FileCard.tsx has no focused prop or scrollIntoView logic.
- Fix: Add focused?: boolean; when focused, set open=true, call ref.current?.scrollIntoView({ block: 'center' }) in useEffect, and apply outline style via CSS variable.

8) S6 · AC-45 — Logging likely omits required fields (inputs, dropped) or may leak raw output
- Problem: Plan says “finally log line with AC-45 fields only” but acceptance only checks “no prompt or output text”; risks under-logging or accidental raw text logging.
- Evidence: S6 Acceptance: “log object has no prompt or output text” (no mention of inputs/dropped).
- Fix: Ensure final log includes { prId, provider, model, tokensIn, tokensOut, costUsd, attempts, durationMs, inputs: inputs.map({kind,status}), dropped } and explicitly omit prompt/result.raw.

9) S13 · AC-4 — e2e assumes PR #483 exists with no brief but no seed guarantees it
- Problem: Flow 14 opens PR #483 expecting “No brief yet”; plan assumes another seed file.
- Evidence: “ASSUMPTION A6: hermetic e2e also seeds … PR #483”; S7 seeds only #482.
- Fix: Either seed PR #483 with no brief in server/src/db/seed.ts or add a hermetic e2e seeder for #483; otherwise skip that check.

## Should fix

10) S5 · D1 token accounting — per-input tokens not stored
- Problem: BriefInput has tokens?: int but plan never sets it; useful for observability/debugging.
- Evidence: S5 baseInputs/mergeCuts do not mention tokens; S2 fitBriefFacts computes tokens but not merged per input.
- Fix: Extend fitBriefFacts to return per-kind token counts; merge into inputs[i].tokens in mergeCuts.

11) S3/S2 · Double timeout paths can conflict
- Problem: withTimeout plus SDK timeout plus AbortSignal may race unpredictably.
- Evidence: server/src/adapters/llm/openai.ts uses withTimeout; reviewer-core OpenRouterProvider sets client timeout 90s; S2 adds AbortController timeout at 60s.
- Fix: Prefer a single 60s abort: pass signal; drop withTimeout on server adapters for structured calls when signal is provided, or treat TimeoutError as a no-retry abort and avoid an extra timer.

12) S11 · AC-20 — Navigation should preserve unrelated query params
- Problem: router.push(diffFileHref(...)) may drop existing “trace” or others; Back stack fine but context lost.
- Evidence: page.tsx setParam merges params; but Overview path builder is new.
- Fix: diffFileHref(currentSearch) should merge tab=diff and file=… with existing params.

13) S10 · AC-26 — Ensure clickable file refs are always keyboard-activable
- Problem: Using a non-button element would break keyboard; plan says button but easy to regress.
- Evidence: Not in code; just a guard.
- Fix: In BriefFileRef use <button type="button"> for changed files; unit test Tab/Enter activation.

14) S5 · D7 path normalisation — risk refs with trailing ranges must be stripped before matching
- Problem: If not stripped, “a/b.ts:12-18” won’t match changed path set.
- Evidence: S5 normalisePath mentions suffix stripping; ensure applied on both risk refs and focus items.
- Fix: Apply normalisePath to every incoming path before set membership; add tests for “./a.ts” and “/a.ts:10-12”.

15) S6 · AC-41 — Provider name in stored brief when provider returns empty model
- Problem: Some providers don’t echo model; risk storing empty model.
- Evidence: Onboarding copies result.model || choice.model; S6 doesn’t explicitly say same.
- Fix: Store model = result.model || resolved.model; provider from resolveFeatureModel.

16) S4 · AC-36 — Specs missing reason wording must match spec
- Problem: Reason strings drive UI; slight mismatch breaks tests.
- Evidence: Plan lists “none attached / clone missing / none readable”; spec wants “missing with the reason”.
- Fix: Use precise strings from spec: e.g., “no documents attached to enabled agents”, “clone_missing”, “none_readable” (or codify exact messages and assert in unit tests).

17) S11 · AC-2 — RiskAreas must render even when Intent card errors
- Problem: IntentCard currently renders separate Card variants; footer injection can be skipped in error state.
- Evidence: client/.../IntentCard.tsx has multiple returns; must ensure footer rendered “in every state”.
- Fix: Refactor IntentCard to always render one Card wrapper whose body varies; include footer slot unconditionally; add tests for error/empty states.

## Nits

18) S10 — Add aria-labels for severity that include the word (“high/medium/low”)
- Problem: Relying on color alone is insufficient.
- Evidence: Plan says “aria-label contains the severity”; ensure implemented.
- Fix: <Icon … aria-label={`Risk severity: ${sev}`} />

19) S9 — Use relative time locale consistently
- Problem: useFormatter().relativeTime can vary by threshold; tests may be flaky.
- Evidence: Not fixed, but seen in Intent card pattern.
- Fix: Snapshots: mock Date.now and intl locale in tests.

20) S11 — Section label “PR brief”
- Problem: Case/spacing mismatches can break tests.
- Evidence: No string source listed for section label.
- Fix: Add a i18n key for the section label in messages/en/brief.json and use it.

21) S8 — Error toast message surface
- Problem: Relying solely on MutationCache toast may hide provider-specific messages if not an Error.
- Evidence: client/src/lib/providers.tsx:41-43 toasts err.message; some APIs return non-Error.
- Fix: Ensure POST hook unwraps ApiError and throws Error(message) for consistent toasts.

22) S12 — scrollIntoView behavior
- Problem: Not all browsers support smooth options uniformly in tests.
- Evidence: Tests will mock scrollIntoView; keep simple.
- Fix: Call element.scrollIntoView() without options in production; shim in tests.

23) S7 — Seed brief uses paths that must exist in seeded PR files
- Problem: If paths drift, e2e clicks will break.
- Evidence: server/src/db/seed.ts seeded file paths comment at :128-131 suggests they exist; keep aligned.
- Fix: Add an assertion in seed that PR #482 pr_files includes those paths; update if seeds change.

24) S2 — OpenRouterProvider SDK retries default to 2
- Problem: Can inflate attempts in logs compared to “repair attempts” budget.
- Evidence: reviewer-core/src/llm/openrouter.ts constructor sets maxRetries: opts.maxRetries ?? 2.
- Fix: For brief generation, instantiate OpenRouterProvider with maxRetries: 0 to avoid transport retries, or document that “attempts” counts schema repairs only.

25) S6 — Single-flight map memory safety
- Problem: If service throws before setting map, callers won’t join.
- Evidence: Pattern must set map before awaiting; plan suggests p = runGeneration(...).finally(...); set then return.
- Fix: Ensure code sets inFlight.set(prId, p) before awaiting; add unit test for double-click join.