# Skill editor panel (client reference)

The route `/skills/<id>` shows the skills list on the left and the selected skill's editor panel on the right.
The Context tab attaches repo documents to the skill; the server side is in
[../../server/docs/project-context.md](../../server/docs/project-context.md), the hooks in
[project-context.md](project-context.md).

## Route and URL state

- `src/app/skills/[id]/page.tsx` renders `SkillEditorView` (`_components/SkillEditorView`).
- The selected skill is the path id. The tab is `?tab=`, either `config` or `context`
  (`SKILL_TABS` in `constants.ts`). A missing or unknown value opens Config (`parseTab`).
- `skillHref(id, tab)` builds `/skills/<id>?tab=<tab>` and URL-encodes the id.
- Selecting a tab calls `router.replace`, so no history entry is added. Clicking another skill in the list
  calls `router.push` and keeps the current tab. Selecting the current tab or skill does nothing.
- The breadcrumb is "Skills Lab" / "Skills" (link to `/skills`) / the skill name.

## Layout and states

- Left: `SkillCard` items (`src/app/skills/_components/SkillCard`), the one matching the path id is `active`.
  Each card has the global enabled switch and a trash button, as on `/agents/<id>`. Deleting the open skill
  returns to `/skills`.
  While `useSkills` loads, four skeleton cards show. If it fails, the list shows an error state with retry
  and the panel stays usable.
- Right: `SkillPanel` with a skeleton while the skill loads, then the header and tabs.
- The header shows the skill name and a mono badge `v<n>` from `skill.version`.
- A 404 from `useSkill` shows "Skill not found" with a link to `/skills`. Any other error shows the error
  message with retry. Both replace only the right side.

## Config tab

`SkillConfigTab` shows `SkillFormFields` (name, description, type, body) and Save. An imported skill
(`source: imported_file`) shows a note above the form: "Imported from a file: someone else's instructions.
Read the body before you enable it."

- Save is disabled while the draft is invalid or a save is pending.
- A successful save calls `useUpdateSkill` and shows the toast "Skill saved (v<n>)." with the returned version.
- A failed save keeps the draft and shows the error message inline (`role="alert"`).
- Edits typed while a save is in flight are kept and stay dirty. A save that resolves after the tab has
  unmounted only shows the toast.
- The tab is mounted with `key={skill.id}`, so another skill starts a fresh draft.
- The tab reports whether the draft differs from the last saved values. While it does, leaving the Config tab
  (another tab or another skill) asks `window.confirm("Discard unsaved changes?")`. Cancel keeps the view and
  the edits, OK drops them.

## Context tab

`SkillContextTab` renders `ContextAttachList` with `variant="skill"` (see
[project-context.md](project-context.md)). It shows the title "Project context to use", the line
"Any agent using this skill inherits these documents.", the filter, the document rows and a
"Serializes as" box: the `## Project context` heading and one line per attached path. Changes save on their
own, without the Config tab's Save.

Skill rows (`AttachRow` with `variant="skill"`):

- a checkbox labelled with the file name, the folder path in muted text, and the token count;
- a drag handle on attached rows, moved with ArrowUp and ArrowDown on the handle;
- an icon-only eye button that toggles the preview; its accessible name contains the full path and it sets
  `aria-expanded`;
- no `#n` position and no type badge. Agent rows keep both and a labelled Preview button.

## Entry points

- A card on `/skills` opens `/skills/<id>?tab=config`, like an agent card on `/agents`. There is no preview
  drawer.
- `SkillEditorModal` only creates skills. After a successful create, `SkillsListView` opens
  `/skills/<newId>?tab=context`. A failed create keeps the modal open and does not navigate.
- A skill imported from a file opens `/skills/<newId>?tab=config`.
- Delete (trash on the card, `useConfirmDeleteSkill`): `window.confirm`, then `DELETE /skills/:id` and the toast
  "Skill "<name>" deleted.".
- Version history has no UI until the Versions tab (SPEC-02 Non-goals); `GET /skills/:id/versions` is unchanged.
