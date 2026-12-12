## Development Plan — Skill editor panel (split view, Config + Context tabs)
Spec: `docs/specs/SPEC-02-skill-editor-panel.md` · Branch `feat/spec-01-project-context` @ `cdf2ecf` (+ uncommitted SPEC-01 work) · Modules: client, e2e
**Goal:** Add the `/skills/<id>` split view (skills list on the left, editor panel on the right with Config and Context tabs held in `?tab=`). The modal becomes create-only, and skill Context rows get the design-6 layout.
**Scope:** In: AC-1…AC-32, NFR-1, NFR-2 · Out: server, contracts, reviewer-core, mcp (D8); architecture and security review are done by separate agents.

### AC coverage
| AC | Steps | Verify | Tests (Test plan) |
|---|---|---|---|
| AC-1, AC-2, AC-3, AC-6, AC-7, AC-8, AC-9 | S5 | unit | `SkillEditorView.test.tsx`, `SkillEditorView/helpers.test.ts` |
| AC-4, AC-5, AC-22 | S4 | unit | `SkillPanel.test.tsx` |
| AC-10, AC-11, AC-12 | S2 | unit | `SkillsListView.test.tsx` |
| AC-13, AC-14, AC-15, AC-16 | S3 | unit | `SkillConfigTab.test.tsx` |
| AC-17, AC-28, AC-29 | S3 (dirty signal), S5 (guard) | unit | `SkillEditorView.test.tsx` |
| AC-18, AC-19, AC-21 | S4 | unit | `SkillContextTab.test.tsx` (moved) |
| AC-20, AC-30, AC-31, AC-32 | S1 | unit | `ContextAttachList.test.tsx`, `ContextAttachList/helpers.test.ts` |
| AC-23, AC-24, AC-25, AC-26 | S5 | unit | `SkillEditorView.test.tsx` |
| AC-27 | S6 | e2e | flow `08-skills` |
| NFR-1 | S1, S5 | unit | `ContextAttachList.test.tsx` (eye button accessible name), `SkillEditorView.test.tsx` |
| NFR-2 | S5 | unit | `SkillEditorView.test.tsx` (only the skill, skills and context hooks are called) |

### Context used
- INSIGHTS `client/INSIGHTS.md`:
  - "Mock hooks by alias (`vi.mock("@/lib/hooks/…")`)": the moved `SkillContextTab` test and every new test mock through `@/`, so the moves do not leave stale mocks.
  - "jsdom ignores `<fieldset disabled>`": the AC-14 Save test asserts `disabled` and that no PUT is sent.
  - "Test the error toast through the global `MutationCache`": AC-16 checks the inline error, not a local toast.
  - "Runtime imports from `@devdigest/shared`": `import type` only.
- INSIGHTS `e2e/INSIGHTS.md`:
  - "Assert text from the page, not the nav label": the sidebar has "Project Context", so S6 checks the Context tab through the URL (`tab=context`) and the page string "Project context to use", never a bare "Context".
  - "`wait --text` before `find text … click`": S6 follows this.
- Earlier implementation: SPEC-01 S10 (uncommitted) put `SkillContextTab` inside `SkillEditorModal`. It is reused and moved, not rewritten. `ContextAttachList` already takes `variant: "agent" | "skill"` (`ContextAttachList.tsx:27`), but `AttachRow` ignores it.
- Pattern copied: `client/src/app/agents/[id]/page.tsx` (tab parsing `:26-31`, list click keeping the tab `:84`, skeleton `:91-96`). That page is a "use client" page holding screen logic, a known deviation. The new page stays thin and the logic goes into a view.

### Constraints
- Client only. No change to either `vendor/shared` copy and no migration (D8).
- `page.tsx` has no `"use client"` and renders `<SkillEditorView />`. Data comes only through `@/lib/hooks/skills` and `@/lib/hooks/project-context`. Strings go in `messages/en/skills.json` and `context.json`. UI comes only from `@devdigest/ui`. Imports use `@/`.
- `SkillCard` gets a second consumer (`/skills` and `/skills/[id]`), so it moves up to `app/skills/_components/SkillCard/`. The parent route's `_components` may be used by its child routes, as `agents/[id]` uses `agents/_components/AgentCard`.
- `SkillContextTab` moves to the new route (D5). `ContextAttachList`, `AttachRow` and `DocPreview` stay in `src/components/project-context/`.

### Skill map
| Step | Files | Skills the implementer must load |
|---|---|---|
| S1 | `client/src/components/project-context/ContextAttachList/**` (.tsx, .ts, tests) | frontend-ui-architecture, react-best-practices (.tsx), react-testing-library (tests) |
| S2 | `client/src/app/skills/**` (SkillsListView, SkillEditorModal, SkillCard move), `client/messages/en/skills.json` | frontend-ui-architecture, react-best-practices, next-best-practices, react-testing-library (tests) |
| S3, S4, S5 | `client/src/app/skills/[id]/**` | frontend-ui-architecture, react-best-practices, next-best-practices, react-testing-library (tests) |
| S6 | `e2e/specs/08-skills.flow.json` | none |

### Steps
**S1 [client] Skill variant of `AttachRow`** · Depends on: —
- Files: modify `client/src/components/project-context/ContextAttachList/_components/AttachRow/AttachRow.tsx`, `.../AttachRow/styles.ts`, `client/src/components/project-context/ContextAttachList/ContextAttachList.tsx`, `.../ContextAttachList/helpers.ts`, `.../helpers.test.ts`, `.../ContextAttachList.test.tsx`, `client/messages/en/context.json`
- Covers: AC-20, AC-30, AC-31, AC-32, NFR-1
- Change:
  - Add `variant: "agent" | "skill"` to `AttachRowProps`. `ContextAttachList` passes its `variant` through.
  - Add the pure helper `splitPath(path): { name: string; folder: string }` to `helpers.ts`.
  - Skill rows show: drag handle on attached rows, a checkbox labelled with the file name, the folder in muted text, tokens, and an icon-only eye button (`aria-label` = the existing `attach.previewLabel` with the path, plus `aria-expanded`).
  - Skill rows drop `#n` and the type badge.
  - A missing doc keeps the "not found" badge and Detach (SPEC-01).
  - The agent branch stays as it is.
- Acceptance: the skill variant test finds the handle, name, folder, tokens and an eye button named by the path, and finds no type badge and no `#n`. The existing agent test (`ContextAttachList.test.tsx:49`) passes unchanged.
- Anchors: `client/src/components/project-context/ContextAttachList/_components/AttachRow/AttachRow.tsx:21` — props interface · `client/src/components/project-context/ContextAttachList/_components/AttachRow/AttachRow.tsx:91` — `#n` position and type badge · `client/src/components/project-context/ContextAttachList/_components/AttachRow/AttachRow.tsx:108` — Preview button to turn into an eye icon · `client/src/components/project-context/ContextAttachList/ContextAttachList.tsx:148` — `AttachRow` call to pass `variant` · `client/src/components/project-context/ContextAttachList/ContextAttachList.test.tsx:132` — existing skill-variant test to extend
- Verify: `node .claude/agents/scripts/verify.mjs client --related client/src/components/project-context/ContextAttachList/_components/AttachRow/AttachRow.tsx client/src/components/project-context/ContextAttachList/ContextAttachList.tsx client/src/components/project-context/ContextAttachList/helpers.ts`

**S2 [client] Create-only modal, Edit and create navigation, hoist `SkillCard`** · Depends on: —
- Files:
  - move `client/src/app/skills/_components/SkillsListView/_components/SkillCard/*` → create `client/src/app/skills/_components/SkillCard/` (route-owned, shared with the child route)
  - modify `client/src/app/skills/_components/SkillsListView/SkillsListView.tsx`, `.../SkillsListView.test.tsx`, `client/src/app/skills/_components/SkillsListView/_components/SkillEditorModal/SkillEditorModal.tsx`, `client/messages/en/skills.json`
- Covers: AC-10, AC-11, AC-12
- Change:
  - Strip the modal's `skill` prop, `Tabs`, the `SkillContextTab` import and the update path. It keeps create, its toast and its inline error.
  - In `SkillsListView`, `Editor` becomes a `creating` boolean.
  - Drawer `onEdit` → `router.push(\`/skills/${id}?tab=config\`)`.
  - Create `onSaved` → `router.push(\`/skills/${sk.id}?tab=context\`)`.
  - `ImportSkillModal` keeps `setPreviewId`.
  - Remove the now unused `editor.editTitle` and `editor.tabs.details` keys. Add `editor.tabs.config`.
  - The `SkillContextTab` folder stays in place until S4. The modal no longer imports it.
- Acceptance:
  - Pressing Edit in the drawer pushes `/skills/<id>?tab=config`.
  - A successful create pushes `/skills/<newId>?tab=context`.
  - A failed create does not navigate.
  - The modal renders no tablist.
- Anchors: `client/src/app/skills/_components/SkillsListView/SkillsListView.tsx:18` — `Editor` union to simplify · `client/src/app/skills/_components/SkillsListView/SkillsListView.tsx:38` — modal and drawer wiring (onSaved, onEdit) · `client/src/app/skills/_components/SkillsListView/SkillsListView.tsx:108` — `SkillCard` use (import path changes) · `client/src/app/skills/_components/SkillsListView/_components/SkillEditorModal/SkillEditorModal.tsx:17` — props, tab state and Tabs (`:75`) to remove · `client/src/app/skills/_components/SkillsListView/SkillsListView.test.tsx:96` — create test (add a `next/navigation` mock)
- Verify: `node .claude/agents/scripts/verify.mjs client --related client/src/app/skills/_components/SkillsListView/SkillsListView.tsx client/src/app/skills/_components/SkillsListView/_components/SkillEditorModal/SkillEditorModal.tsx client/src/app/skills/_components/SkillCard/SkillCard.tsx`

**S3 [client] `SkillConfigTab`** · Depends on: S2
- Files:
  - create `client/src/app/skills/[id]/_components/SkillEditorView/_components/SkillPanel/_components/SkillConfigTab/{SkillConfigTab.tsx,SkillConfigTab.test.tsx,index.ts,styles.ts}`
  - modify `client/messages/en/skills.json`
- Covers: AC-13, AC-14, AC-15, AC-16, AC-17
- Change:
  - Props: `{ skill: Skill; onDirtyChange: (dirty: boolean) => void }`.
  - `SkillFormFields` with a `toDraft(skill)` draft and `bodyHintEdit`.
  - Save is disabled while `!isDraftValid || isPending`.
  - Save calls `useUpdateSkill().mutateAsync`, then shows the toast `editor.saved` with the returned version, then resets the baseline.
  - On failure it keeps the draft and shows `role="alert"` with the error message.
  - It reports dirty as draft ≠ `toDraft(skill)`. This is the signal S5 guards (AC-17).
- Acceptance: AC-13 to AC-16 pass in the test, including no PUT while Save is disabled. The dirty callback fires on edit and clears after save.
- Anchors: `client/src/app/skills/_components/SkillsListView/_components/SkillEditorModal/SkillEditorModal.tsx:37` — submit, toast and error logic to copy · `client/src/components/skills/SkillFormFields/SkillFormFields.tsx:1` — form fields component to reuse
- Verify: `node .claude/agents/scripts/verify.mjs client --related client/src/app/skills/[id]/_components/SkillEditorView/_components/SkillPanel/_components/SkillConfigTab/SkillConfigTab.tsx`

**S4 [client] `SkillPanel` (header, tabs) and move `SkillContextTab`** · Depends on: S3
- Files:
  - create `client/src/app/skills/[id]/_components/SkillEditorView/_components/SkillPanel/{SkillPanel.tsx,SkillPanel.test.tsx,index.ts,styles.ts}`
  - move `client/src/app/skills/_components/SkillsListView/_components/SkillEditorModal/_components/SkillContextTab/*` → create `.../SkillPanel/_components/SkillContextTab/*`, then delete the old folder
  - modify `client/messages/en/skills.json`
- Covers: AC-4, AC-5, AC-18, AC-19, AC-21, AC-22
- Change:
  - Props: `{ skill: Skill | undefined; loading: boolean; tab: SkillTab; onTab; onDirtyChange }`.
  - While loading, the panel shows a skeleton.
  - Otherwise the header shows the name (ellipsis plus `title`) and `<Badge mono>v{version}</Badge>`, then `Tabs` with Config and Context, then the body.
  - Render `<SkillConfigTab key={skill.id}>` so a skill switch drops edits.
  - The Context tab keeps the title, the inherit line, `ContextAttachList` with its "<n> attached" count and filter, and the "Serializes as" box.
- Acceptance: the header shows `v<n>`, the tablist is exactly [Config, Context], and the skeleton shows while loading. The moved Context test asserts the title, the count, the inherit line, the filter input and "Serializes as".
- Anchors: `client/src/app/agents/[id]/page.tsx:91` — skeleton and header layout to mirror · `client/src/app/agents/[id]/_components/AgentEditor/AgentEditor.tsx:17` — `Tabs` usage to copy · `client/src/app/skills/_components/SkillsListView/_components/SkillEditorModal/_components/SkillContextTab/SkillContextTab.tsx:62` — attach list and serialized box being moved
- Verify: `node .claude/agents/scripts/verify.mjs client --related client/src/app/skills/[id]/_components/SkillEditorView/_components/SkillPanel/SkillPanel.tsx client/src/app/skills/[id]/_components/SkillEditorView/_components/SkillPanel/_components/SkillContextTab/SkillContextTab.tsx`

**S5 [client] Route `/skills/[id]` and `SkillEditorView`** · Depends on: S4
- Files:
  - create `client/src/app/skills/[id]/page.tsx` (thin route)
  - create `client/src/app/skills/[id]/_components/SkillEditorView/{SkillEditorView.tsx,SkillEditorView.test.tsx,index.ts,styles.ts,constants.ts,helpers.ts,helpers.test.ts}`
  - modify `client/messages/en/skills.json`
- Covers: AC-1, AC-2, AC-3, AC-6, AC-7, AC-8, AC-9, AC-17, AC-23, AC-24, AC-25, AC-26, AC-28, AC-29, NFR-1, NFR-2
- Change:
  - `constants.ts`: `SKILL_TABS = ["config","context"] as const`.
  - `helpers.ts`:
    - `parseTab(raw: string | null): SkillTab` (anything unknown → `"config"`)
    - `skillHref(id: string, tab: SkillTab): string`
  - The view reads `useParams` and `useSearchParams` and calls `useSkills()` and `useSkill(id)`.
  - Left list: `SkillCard` with `active={sk.id===id}`, a click → `router.push(skillHref(sk.id, tab))`, a skeleton while loading, and on error an `ErrorState` with retry while the panel still renders.
  - Tab change → `router.replace`.
  - Guard: if `dirty && tab==="config"`, ask `window.confirm(t("editor.discardConfirm"))` (text "Discard unsaved changes?") before a tab change or skill click. Cancel keeps everything. Confirm sets dirty to false, then navigates.
  - Errors: `ApiError.status===404` shows "Skill not found" with a `next/link` to `/skills`. Any other error shows `ErrorState` with the message and retry.
  - Breadcrumb: `[Skills Lab, {Skills, href:"/skills"}, name]`.
- Acceptance: every listed AC is asserted in `SkillEditorView.test.tsx`, with `@/lib/hooks/skills`, `@/lib/hooks/project-context`, `next/navigation` and `@/components/app-shell` mocked by alias. NFR-2 is shown by mocking only those hooks.
- Anchors: `client/src/app/agents/[id]/page.tsx:26` — tab parse and `router.replace` pattern · `client/src/app/agents/[id]/page.tsx:39` — full error state to adapt · `client/src/app/agents/[id]/page.tsx:53` — split layout and list click keeping the tab (`:84`) · `client/src/lib/hooks/skills.ts:37` — `useSkills` and `useSkill` · `client/src/lib/api.ts:8` — `ApiError.status` for the 404 branch
- Verify: `node .claude/agents/scripts/verify.mjs client --related client/src/app/skills/[id]/page.tsx client/src/app/skills/[id]/_components/SkillEditorView/SkillEditorView.tsx client/src/app/skills/[id]/_components/SkillEditorView/helpers.ts`, then `node .claude/agents/scripts/verify.mjs client --full` at the end of the batch.

**S6 [e2e] Extend flow 08 with Edit → panel** · Depends on: S5
- Files: modify `e2e/specs/08-skills.flow.json`
- Covers: AC-27
- Change: after the "preview drawer renders" step, add these steps:
  1. `find role button click --name Edit`
  2. `wait --url /skills/`
  3. `wait --url tab=config`
  4. `wait --text "Save skill"`
  5. `find role button click --name Context`
  6. `wait --url tab=context`
  7. `wait --text "Project context to use"`

  Update `description` (still read-only).
- Acceptance: the flow passes against a freshly seeded DB.
- Anchors: `e2e/specs/08-skills.flow.json:10` — "preview drawer renders" step; insert the new steps after it, before "load the agents page" (`:11`)
- Verify: `jq . e2e/specs/08-skills.flow.json`. The run itself (`npm run e2e:hermetic`) happens in the main session, because verify.mjs refuses e2e flows.

### Execution batches
| Batch | Steps | Packages | After | Parallel with |
|---|---|---|---|---|
| B1 | S1, S2, S3 | client | — | — |
| B2 | S4, S5 | client | B1 | — |
| B3 | S6 | e2e | B2 | — |

### Test plan
- **client:**
  - update `ContextAttachList.test.tsx` and `SkillsListView.test.tsx`
  - add a test for `splitPath` to `helpers.test.ts`
  - move `SkillContextTab.test.tsx`
  - add `SkillConfigTab.test.tsx`, `SkillPanel.test.tsx`, `SkillEditorView.test.tsx` and `SkillEditorView/helpers.test.ts`
  - Command: `node .claude/agents/scripts/verify.mjs client --full`
  - Docker: no
- **e2e:** flow `08-skills` (main session, full stack plus a seeded DB).

### Recommendations
- R1 Reuse `SkillCard` in the left list instead of writing a compact list item. Why: it already has `active`, `aria-pressed` and ellipsis with `title` (`client/src/app/skills/_components/SkillsListView/_components/SkillCard/SkillCard.tsx:38,49`). Benefit: no new component, and the long-name edge case is already covered. Cost: the cards are taller than `AgentCard` and carry the enabled switch. Needs user decision: no.
- R2 Use `window.confirm` for "Discard unsaved changes?". Why: the same pattern is in `SkillPreviewDrawer.tsx:33` and `AgentCard.tsx:46`. Benefit: no new modal component, and it is testable with `vi.spyOn(window, "confirm")`. Cost: native dialog styling. Needs user decision: no.

### Risks & open questions
- [RISK] `useSearchParams` in a client view: `[id]` is a dynamic route, so it is not statically prerendered and needs no Suspense, the same as `agents/[id]`. If `next build` complains, wrap the view in `<Suspense>` in `page.tsx`.
- [RISK] Unsaved-edits guard: the browser Back button and sidebar links bypass it. The spec limits AC-17 to switching skill or tab.
- [ASSUMPTION] A1: the AC-18 "<n> attached" count may stay in the `ContextAttachList` toolbar, which is rendered inside the Context tab. The S4 test asserts it there.
- [RISK] `client/docs/project-context.md` (SPEC-01, untracked) describes the modal Context tab. doc-writer must update it.

### Questions for the user
1. Execution mode? — a) Multi-agent (Recommended) · b) Single agent.

### Notes for reviewers
- **Architecture-sensitive:**
  - `SkillCard` hoisted to `app/skills/_components/` for the child route.
  - `SkillContextTab` moved under `skills/[id]`.
  - `AttachRow` gains a variant prop while the agent branch stays unchanged.
  - `page.tsx` stays thin (unlike `agents/[id]/page.tsx`).
- **Correctness-sensitive:**
  - Dirty state across skill switch: `key={skill.id}` remount plus confirm. Dirty must reset after confirm and after a successful save.
  - `tab` is preserved on list clicks.
  - 404 detection goes through `ApiError.status`.
  - Create → navigate happens only on success.
  - The modal no longer has an update path.
- **Security-sensitive:**
  - URL `id` and `tab`: `tab` is whitelisted, and `id` goes only to `GET /skills/:id`.
  - Skill name, description and doc paths render as React text. The body stays in a textarea.

### User answers (2026-12-11)
- Q1 Execution mode: multi-agent.
- Run `/run-plan` now: yes.
