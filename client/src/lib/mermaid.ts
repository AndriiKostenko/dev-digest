/** Mermaid diagrams must start with a known graph keyword. Anything else
 *  (prose, JSON like {"type":"Buffer"...}, empty) is not a diagram → skip. */
const MERMAID_RE =
  /^\s*(flowchart|graph|sequenceDiagram|classDiagram|stateDiagram(-v2)?|erDiagram|journey|gantt|pie|mindmap|timeline|gitGraph|quadrantChart|requirementDiagram|C4Context)\b/;

/** Cheap synchronous check that a string can be a Mermaid diagram (MermaidDiagram renders nothing otherwise). */
export function looksLikeMermaid(src: string): boolean {
  return MERMAID_RE.test(src.trim());
}
