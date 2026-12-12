# Spec: Skill editor panel (split view with Config and Context tabs, design 6)
Spec ID: SPEC-02
Status: approved
Supersedes: docs/specs/SPEC-01-project-context.md (AC-26 only; every other SPEC-01 criterion stays in force)

## Problem and user
A skill author attaches project documents to a skill (SPEC-01). Design 6 ("Skill Editor · Context (project docs)")
puts this in a split view on the Skills Lab: the skills list on the left and the selected skill's editor in a
right-hand panel with tabs. The implementation instead put the Context tab inside `SkillEditorModal`
(`client/src/app/skills/_components/SkillsListView/_components/SkillEditorModal/SkillEditorModal.tsx`), reached
via skill card → `SkillPreviewDrawer` → Edit, with Details | Context tabs, because SPEC-01 AC-26 only said "the
skill editor shall have a Context tab". When the user checked the result against design 6, they judged the
feature not implemented: the author cannot open a skill's editor by URL, cannot switch skills without closing a
modal, and the Context rows do not match the design.

## Goals / Non-goals
- Goal: a route `/skills/<id>` that shows the skills list on the left and the selected skill's editor panel on the
  right, like `/agents/<id>` (answered by the user).
- Goal: the panel has two tabs, Config (the existing skill form fields) and Context (SPEC-01 attach list in the
  design-6 layout), the tab kept in `?tab=config|context` (answered by the user).
- Goal: the card grid's preview drawer opens the panel for editing; creating a skill opens the new skill's panel on
  the Context tab (answered by the user).
- Non-goal: the Preview, Evals, Stats and Versions tabs and the "Run on evals" button shown in design 6; a later
  spec (answered by the user).
- ~~Non-goal: moving Delete, the enabled toggle or version history out of `SkillPreviewDrawer`; they stay there
  (answered by the user).~~ Superseded by Amendment 1: the drawer is removed.
- Non-goal: a create form inside the panel; creation stays in the modal (answered by the user).
- Non-goal: attaching documents to a skill before its first save; Context stays edit-only (answered by the user).
- Non-goal: any server, contract or reviewer-core change; attachment storage, APIs and run injection stay as in
  SPEC-01.
- Non-goal: changing the agent editor's Context tab (SPEC-01 AC-25).

## User stories
- As a skill author, I want to open a skill's editor at a URL with its tab, so that I can return to it or share it.
- As a skill author, I want the skills list beside the editor, so that I can switch skills without closing a modal.
- As a skill author, I want to attach documents right after creating a skill, so that I do not have to find it
  again.

## Acceptance criteria (EARS)

Route, layout and selection
- **AC-1** WHEN the user opens `/skills/<id>` for an existing skill, the client shall show the skills list on the
  left and that skill's editor panel on the right. [Verify: unit]
- **AC-2** The skills list on `/skills/<id>` shall mark the skill whose id is in the path as selected.
  [Verify: unit]
- **AC-3** WHEN the user clicks another skill in the left list, the client shall open `/skills/<thatId>` with the
  current `tab` value kept. [Verify: unit]
- **AC-4** The editor panel header shall show the skill name and a mono version badge `v<n>`, where n is the skill's
  current `version`. [Verify: unit]
- **AC-5** The editor panel shall show exactly two tabs, Config and Context, in that order. [Verify: unit]
- **AC-6** WHEN `/skills/<id>` opens with `?tab=context`, the editor panel shall show the Context tab.
  [Verify: unit]
- **AC-7** IF `?tab=` is missing or is not `config` or `context`, THEN the editor panel shall show the Config tab.
  [Verify: unit]
- **AC-8** WHEN the user selects a tab, the client shall replace the URL's `tab` query value with that tab's key,
  without adding a history entry. [Verify: unit]
- **AC-9** The `/skills/<id>` breadcrumb shall link "Skills" to `/skills`. [Verify: unit]

Entry points
- **AC-10** (superseded by AC-33) WHEN the user presses Edit in `SkillPreviewDrawer`, the client shall open `/skills/<id>?tab=config`.
  [Verify: unit]
- **AC-11** The skill editor modal shall only create skills; it shall have no edit mode and no tabs.
  [Verify: unit]
- **AC-12** WHEN the create modal saves a new skill, the client shall open `/skills/<newId>?tab=context`.
  [Verify: unit]

Config tab
- **AC-13** The Config tab shall show the selected skill's name, description, type and body in the existing skill
  form fields, with a Save button. [Verify: unit]
- **AC-14** WHILE any form field is invalid or a save is in flight, the Config tab shall disable Save.
  [Verify: unit]
- **AC-15** WHEN the user presses Save on the Config tab, the client shall update the skill through the API and show
  the toast "Skill saved (v<n>)." with the returned version. [Verify: unit]
- **AC-16** IF saving the Config tab fails, THEN the Config tab shall keep the edited values and show the error
  message inline. [Verify: unit]
- **AC-17** IF the user selects another skill or tab while the Config tab has unsaved edits, THEN the client shall
  ask "Discard unsaved changes?" before leaving the Config tab (answers: AC-28, AC-29). [Verify: unit]

Context tab (replaces SPEC-01 AC-26)
- **AC-18** The Context tab shall show the title "Project context to use", an "<n> attached" count and the line
  "Any agent using this skill inherits these documents." [Verify: unit]
- **AC-19** The Context tab shall show the "Filter documents…" input at the top right of the document list.
  [Verify: unit]
- **AC-20** The Context tab shall show each document row with a checkbox, the file name, the folder path in muted
  text, the token count and an eye-icon button that toggles the preview (row details: AC-30–AC-32).
  [Verify: unit]
- **AC-21** The Context tab shall show the "Serializes as" box of SPEC-01 AC-36 below the document list.
  [Verify: unit]

States
- **AC-22** WHILE the selected skill is loading, the editor panel shall show a loading skeleton in place of the
  header and tabs. [Verify: unit]
- **AC-23** WHILE the skills list is loading, the left list shall show a loading skeleton. [Verify: unit]
- **AC-24** IF the API answers 404 for the skill in the path, THEN the page shall show "Skill not found" with a link
  to `/skills`. [Verify: unit]
- **AC-25** IF loading the skill fails for any other reason, THEN the page shall show the error message and a retry
  button. [Verify: unit]
- **AC-26** IF loading the skills list fails, THEN the left list shall show an error with a retry button while the
  editor panel stays usable. [Verify: unit]

End-to-end
- **AC-27** WHEN the user opens a skill's preview drawer on `/skills` and presses Edit, the browser shall reach
  `/skills/<id>?tab=config` showing the Config and Context tabs. [Verify: e2e]

Unsaved Config edits (answered by the user, Q5; follows AC-17)
- **AC-28** WHEN the user answers Cancel to "Discard unsaved changes?", the client shall stay on the current skill
  and the Config tab with the edits kept. [Verify: unit]
- **AC-29** WHEN the user confirms "Discard unsaved changes?", the client shall drop the edits and open the chosen
  skill or tab. [Verify: unit]

Skill Context rows (answered by the user, Q4; details of AC-20)
- **AC-30** The skill Context tab shall show a drag handle on each attached row (SPEC-01 D7). [Verify: unit]
- **AC-31** The skill Context tab rows shall show no type badge and no `#n` position. [Verify: unit]
- **AC-32** The agent editor's Context tab rows shall keep the SPEC-01 AC-25 layout: drag handle, checkbox, path,
  type badge and Preview button. [Verify: unit]

## Edge cases
- Skill deleted in another tab while its panel is open → the next fetch gets 404 → AC-24.
- Deep link to `/skills/<id>?tab=stats` (or any other key) → AC-7, Config tab.
- `/skills/<id>` for a skill of another workspace → the API's 404 → AC-24.
- Skill disabled → the panel still opens and edits it; the enabled toggle stays in the drawer (Non-goals).
- No active repo or clone not ready on the Context tab → SPEC-01 AC-35 applies unchanged.
- Double click on Save → AC-14 disables Save while the save is in flight.
- Create modal fails to save → the modal stays open with the error (existing behaviour), no navigation (AC-12 only on
  success).
- Body edit creates a new version → the header badge shows the new version after save (AC-4, AC-15).
- Switching skills with unsaved Config edits → AC-17.
- Very long skill names in the list or header → truncated with ellipsis and the full name in the `title` attribute
  (same as `AgentCard`), covered by AC-1 tests.
- Refresh on `/skills/<id>?tab=context` → AC-1 and AC-6 restore the same view.

## Design review
Sources analysed: user text (design 6 as described in the round brief; the image file is not on disk) · user
answers to Q1–Q3 of this round · code `client/src/app/skills/_components/SkillsListView/SkillsListView.tsx`,
`.../SkillEditorModal/SkillEditorModal.tsx`, `.../SkillEditorModal/_components/SkillContextTab/SkillContextTab.tsx`,
`.../SkillPreviewDrawer/SkillPreviewDrawer.tsx`, `client/src/components/project-context/ContextAttachList/ContextAttachList.tsx`,
`.../ContextAttachList/_components/AttachRow/AttachRow.tsx`, `client/src/app/agents/[id]/page.tsx`,
`client/src/app/agents/[id]/_components/AgentEditor/{AgentEditor.tsx,constants.ts}`, `client/src/lib/hooks/skills.ts`,
`e2e/specs/08-skills.flow.json`, `client/INSIGHTS.md`. No `docs/specs/designs/SPEC-02/` folder exists.
devdigest-mcp was not called; the change is client-only and touches no conventions or PR.

- Gaps in the designs:
  - **Missed layout gap (SPEC-01).** SPEC-01's Design review read design 6 only for the Context tab content and
    missed that it is a split view (list left, editor panel right) with a header (name, version badge, "Run on
    evals") and tabs Config / Context / Preview / Evals / Stats / Versions. AC-26 therefore said only "the skill
    editor shall have a Context tab", and the tab went into the existing modal. This spec records the gap and
    replaces AC-26 (D1).
  - Design 6 shows four tabs and a button that do not exist → Non-goals (answered by the user).
  - Design 6 rows show file name, muted folder, tokens and an eye icon; today's shared `AttachRow` shows full path,
    `#n` position, type badge, tokens and a "Preview" text button, plus a drag handle that design 6 does not draw
    but SPEC-01 D7 requires → AC-20, AC-30–AC-32, D9 (answered by the user).
  - Not drawn: loading, 404, load error, list error, unsaved edits → AC-17, AC-22–AC-26, AC-28, AC-29.
- Module interaction: client only. The panel reads `useSkill(id)` and `useSkills()` and saves with
  `useUpdateSkill()` (`client/src/lib/hooks/skills.ts:37-89`); the Context tab keeps SPEC-01's
  `GET|PUT /skills/:id/context` hooks. No server, contract, reviewer-core or mcp change.
- UX improvements:
  - URL-held tab and selection, as on `/agents/<id>` (accepted by the user, AC-3, AC-6–AC-8).
  - After create, land on Context so documents can be attached at once (accepted by the user, AC-12).
  - Unsaved-edits guard (accepted by the user, AC-17, AC-28, AC-29, D10).

## Non-functional requirements
- **NFR-1** The tabs, the left list items, the filter, the checkboxes and the eye-icon buttons shall be reachable
  with Tab and activated with Enter or Space; the eye-icon button shall have an accessible name naming the
  document path. [Verify: unit]
- **NFR-2** The client shall add no API request beyond the skill, skills list, documents and attachments queries
  that `/skills` and SPEC-01 already use. [Verify: unit]

## Inputs and provenance
| Input | Source | Deterministic or generated | Notes |
|---|---|---|---|
| Skill (name, description, type, body, version) | `GET /skills/:id` via `useSkill` | deterministic | |
| Skills list | `GET /skills` via `useSkills` | deterministic | |
| Documents and attachments | SPEC-01 APIs (`/repos/:id/context`, `/skills/:id/context`) | deterministic | unchanged |
| Tab, selected skill | URL path and `?tab=` | deterministic | user-controlled |

## Untrusted inputs
- **URL path id and `?tab=`** are user input: the id is passed only to `GET /skills/:id` (server validates and
  scopes by workspace; unknown → 404, AC-24); `tab` is matched against the two known keys (AC-7) and never rendered
  raw.
- **Skill text** may come from imported skills (`imported_file`, `imported_url`, `community`): name and description
  render as React text (escaped); the body is edited in a textarea, not rendered as HTML.
- **Document names and paths** come from the repo: rendered as text; previews keep SPEC-01's Markdown rules.

## Decisions
- **D1 Amendment of SPEC-01 AC-26 (2026-12-11, answered by the user).** SPEC-01 AC-26 placed the skill Context tab
  in "the skill editor" without the layout; the build put it in `SkillEditorModal`, which does not match design 6.
  The user chose to amend. The approved SPEC-01 cannot be edited in place, so this spec replaces AC-26 with AC-1–AC-32
  here; SPEC-01 AC-27–AC-36 (toggle save, rollback, drag order, filter, preview, not found, too large, unavailable,
  Serializes as) apply to the skill Context tab unchanged. SPEC-01's plan rows for S10 (AC-26, AC-36) need
  re-planning.
- **D2 Route (answered by the user, Q1).** New route `client/src/app/skills/[id]/page.tsx` mirroring
  `client/src/app/agents/[id]/page.tsx`: left skills list, right editor panel, tab in `?tab=` changed with
  `router.replace`. `/skills` keeps the card grid and `SkillPreviewDrawer` with Delete, the enabled toggle and version
  history.
- **D3 Create flow (answered by the user, Q2).** `SkillEditorModal` keeps create only (form fields, no tabs); on
  success it navigates to `/skills/<newId>?tab=context`. Context stays edit-only.
- **D4 Tab set (answered by the user, Q3).** Only Config and Context; Preview, Evals, Stats, Versions and "Run on
  evals" are left to a later spec.
- **D5 Component moves.** `SkillContextTab` moves out of `SkillEditorModal/_components/` into the new route's
  `_components/`; the shared `ContextAttachList` stays in `src/components/project-context/` (two consumers). The
  skill form stays `src/components/skills/SkillFormFields`.
- **D6 Config save.** Same rules as the modal edit today: a changed body makes a new version, shown in the toast
  (`skills.editor.saved`) and the header badge.
- **D7 e2e.** AC-27 extends `e2e/specs/08-skills.flow.json` (it already opens the preview drawer) with Edit → panel.
- **D8 Contracts.** No contract change in either `vendor/shared` copy.

- **D9 Skill Context rows (answered by the user, Q4).** Skill rows follow design 6 (file name, muted folder path,
  tokens, eye icon) and keep the drag handle on attached rows; the type badge and `#n` position are dropped on skill
  rows only. The agent Context tab keeps the SPEC-01 AC-25 row, so the shared `AttachRow` needs a skill variant.
- **D10 Unsaved edits (answered by the user, Q5).** Leaving the Config tab with unsaved edits asks "Discard unsaved
  changes?"; Cancel keeps the current view and edits.
- **D11 Version badge (answered by the user, Q6).** `v<n>` from `skill.version`, mono badge like the drawer's.

## Open questions
None.

## Amendment 1 (2026-12-12): open the editor from the card, like agents
When the user checked the feature in the app, the Context tab was not discoverable: a card on `/skills` opened
`SkillPreviewDrawer`, and the editor with Config and Context was reachable only through the drawer's Edit
button. On `/agents` a card opens `/agents/<id>` directly. The user asked for the same behaviour and chose
"like agents" for the drawer's Delete and version history (answered by the user, 2026-12-12).

- **AC-33** WHEN the user clicks a skill card on `/skills` (or presses Enter or Space on it), the client shall open
  `/skills/<id>?tab=config`. Replaces AC-10; `SkillPreviewDrawer` is removed. AC-27's e2e path is card → panel.
  [Verify: unit, e2e]
- **AC-34** Each skill card on `/skills` and in the `/skills/<id>` list shall show the global enabled switch and a
  trash button named "Delete <name>", as agent cards do. [Verify: unit]
- **AC-35** WHEN the user presses a card's trash button and confirms "Delete skill "<name>"? …", the client shall
  delete the skill and show the toast "Skill "<name>" deleted."; WHEN the user cancels, nothing is deleted.
  [Verify: unit]
- **AC-36** WHEN the deleted skill is the one open in `/skills/<id>`, the client shall open `/skills`.
  [Verify: unit]
- **AC-37** WHILE the open skill's source is `imported_file`, the Config tab shall show the note "Imported from a
  file: someone else's instructions. Read the body before you enable it." (moved from the drawer). A skill
  imported from a file opens `/skills/<newId>?tab=config`. [Verify: unit]
- Non-goal: a UI for version history; it returns with the Versions tab (Non-goals above). The versions API stays.
