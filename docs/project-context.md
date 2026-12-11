# Project Context (explanation)

Project Context lets a team attach repo documents (specs, design notes, insights) to agents and skills so
local reviews see them. Documents are attached by path. The text is read from the repo's default-branch
clone when a run starts, so edits to a document reach the next run without re-saving anything.

Details per module: [server](../server/docs/project-context.md), [client](../client/docs/project-context.md).
The prompt rendering lives in `reviewer-core` (`renderProjectContext`, see [its README](../reviewer-core/README.md)).

## Containers

```mermaid
flowchart LR
  subgraph Browser
    page["Project Context page<br/>agent and skill Context tabs<br/>run trace drawer"]
  end
  subgraph API["Fastify API"]
    pc["project-context module"]
    rev["reviews module<br/>ReviewRunExecutor"]
    core["reviewer-core<br/>renderProjectContext"]
  end
  db[("Postgres<br/>agent_context_docs<br/>skill_context_docs")]
  clone[/"default-branch clone<br/>(repos.clone_path)"/]
  llm["LLM provider"]
  page -->|"list, read, attach"| pc
  pc --> db
  pc -->|"list and read .md"| clone
  rev -->|"forRun"| pc
  rev --> core
  core -->|"prompt with ## Project context"| llm
```

## A review run

```mermaid
sequenceDiagram
  participant E as ReviewRunExecutor
  participant P as ProjectContextService
  participant D as Postgres
  participant C as Clone on disk
  participant R as reviewer-core
  E->>P: forRun(agentId, clonePath, source local)
  P->>D: agent paths, linked skills with enabled and paths
  loop each collected path, in order
    P->>C: read (max 100 KB, contained in clone)
    C-->>P: text or nothing (missing)
  end
  P->>P: apply 20,000-token budget (read, missing, cut)
  P-->>E: docs, entries, specsTokens
  E->>R: review with specs = docs
  R-->>E: findings, assembly.specs
  E->>D: save trace (specs_read, project_context, specs_tokens), then complete the run
```

## Behaviour worth knowing

- **Order.** The agent's own documents come first, then each enabled linked skill's, in link order. A
  document attached twice appears once, at its first position.
- **Budget.** A run injects at most 20,000 tokens of project context. Once one document does not fit, it
  and every later document are marked `cut` in the trace, even if a later one is small.
- **Missing is not fatal.** A path that no longer exists, is invalid or is over 100 KB is recorded as
  `missing` and the run finishes normally. If project context cannot be loaded at all, the Live Log says
  so and the review runs without it.
- **Untrusted text.** Each document is wrapped as untrusted content labelled with its escaped path, and
  sits in the user message, never the system message.
- **Local runs only.** A `ci` source gets no project context.
- **Not versioned.** Attachments are stored apart from agent and skill versions, see
  [ADR 0001](../server/docs/adr/0001-attachments-in-link-tables.md).
