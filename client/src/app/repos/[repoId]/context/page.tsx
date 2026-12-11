import { ProjectContextView } from "./_components/ProjectContextView";

/* Route: /repos/:repoId/context (Project Context). Thin route entry; the document list and the
   preview are colocated under _components/ProjectContextView. */
export default function ProjectContextPage() {
  return <ProjectContextView />;
}
