# 1. Store document attachments in link tables

## Context

Agents and skills can have Markdown documents attached, as ordered repo-relative paths. The agents
repository writes an immutable snapshot of an agent's configuration into `agent_versions` when the
agent is updated. An attachment stored as a column on `agents` or `skills` could end up in those
snapshots. The usage count ("how many agents use this document") also needs a query by path.

## Decision

Attachments live in two link tables, `agent_context_docs` and `skill_context_docs`, each with
`(owner_id, path, position)`. The alternative, `text[]` columns on `agents` and `skills`, was
rejected. The decision was confirmed by the feature owner in the plan's question 2.

## Status

Accepted.

## Consequences

- Saving attachments does not touch `agents`, `skills` or their version tables, so versions and
  version numbers do not change.
- An index on `path` serves the usage count.
- Two more tables and a repository that replaces a set in a transaction.
- Attachments are not versioned: a version snapshot does not record which documents were attached.
