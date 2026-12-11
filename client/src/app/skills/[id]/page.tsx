import { SkillEditorView } from "./_components/SkillEditorView";

/* Route: /skills/[id] (SPEC-02). Thin route entry: the skills list and the editor panel with
   Config and Context tabs (held in ?tab=) live in _components/SkillEditorView. */
export default function SkillEditorPage() {
  return <SkillEditorView />;
}
