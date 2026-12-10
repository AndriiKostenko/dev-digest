# Cross-module specs

This folder holds only specs for features that span **several modules** (for example `server` + `client`, or
`server` + `mcp`). A feature that lives in one module has its spec in that module: `<module>/specs/`
(`server`, `client`, `reviewer-core`, `e2e`, `mcp`).

## Files

- `SPEC-NN-<slug>.md`: a spec written by the `spec-creator` agent
  ([.claude/agents/spec-creator.md](../../.claude/agents/spec-creator.md)). `NN` is numbered across the whole repo,
  in module folders and here alike. `Status` goes `draft` → `approved` (by the user) → `implemented`.
- `designs/SPEC-NN/`: design screenshots kept with a spec, when the user wants them in the repo.
- Older specs (`M*-*.md`, `pr-self-review.md`) predate this rule and keep their format.

## Rules

- A change to an `approved` or `implemented` spec is a new spec with `Supersedes: <path>`; the old file is not
  edited.
- The modules a cross-module spec touches link to it from their `specs/README.md`.
- `/pr-self-review` matches specs here by file name, branch name or commit message
  ([routing.json](../../.claude/skills/pr-self-review/routing.json)).
