# DevDigest — starter

Local-first AI pull-request review. This is the **starter template**: a
minimal-but-working tool that does exactly one thing end to end — **import a PR
and run an agent review on it**. Every later milestone adds one feature back
(see [_Roadmap_](#roadmap)).

Several standalone packages (no monorepo workspace — each has its own
`package.json` and lockfile; cross-package code is shared through tsconfig path
aliases, not published modules):

| Folder           | Package                     | What it is                                            | Port |
|------------------|-----------------------------|-------------------------------------------------------|------|
| `server/`        | `@devdigest/api`            | Fastify API + Drizzle/Postgres (pgvector)             | 3001 |
| `client/`        | `@devdigest/web`            | Next.js 15 web app (the studio)                       | 3000 |
| `reviewer-core/` | `@devdigest/reviewer-core`  | Pure review engine: diff → prompt → LLM → findings    | —    |
| `e2e/`           | `@devdigest/e2e`            | Deterministic browser e2e (agent-browser)             | —    |
| `mcp/`           | `devdigest-mcp`             | Local stdio MCP server for Claude Code; thin adapter over the HTTP API (npm) | — |
| `server/src/vendor/shared` | `@devdigest/shared` | Zod contracts shared by server, client and reviewer-core (mcp/ keeps its own boundary schemas) | —    |

`repo-intel` (the codebase indexer that powers the **Indexed** badge and feeds
project context into reviews) lives inside the server at
[`server/src/modules/repo-intel`](server/src/modules/repo-intel). Only
**Postgres** runs in Docker; the API and web app run on the host via `pnpm dev`.

## Architecture

```mermaid
flowchart LR
  subgraph Studio["Local studio (your machine)"]
    WEB["client/<br/>Next.js · :3000"]
    API["server/<br/>Fastify · :3001"]
    PG[("Postgres<br/>pgvector")]
    WEB -->|"REST /repos /pulls /agents /runs …"| API
    API --> PG
  end

  CLONE["git clone (add repo)"] --> INDEX["repo-intel<br/>index symbols + import graph<br/>→ repo map"]
  API --> CLONE
  INDEX -->|"repo map = review context"| ENGINE

  ENGINE["reviewer-core/<br/>diff + repo map → prompt → LLM<br/>→ structured findings → grounding gate"]
  LLM["LLM<br/>OpenAI · Anthropic · OpenRouter"]
  API -->|"run review"| ENGINE
  ENGINE --> LLM

  SHARED["@devdigest/shared<br/>Zod contracts"]
  SHARED -.->|"one schema, every package"| WEB
  SHARED -.-> API
  SHARED -.-> ENGINE
```

The review flow end to end: **add a repo** → server clones it and `repo-intel`
indexes it (the **Indexed** badge) → **import PRs** from GitHub → open a PR and
**Review** → `reviewer-core` assembles a prompt from the diff + the repo map,
calls the LLM, validates every finding against the diff (the **grounding gate**
drops hallucinated line references), and persists structured findings with a
severity and score. All local; the only outbound calls are to GitHub (PR data)
and the LLM (via OpenRouter).

Each package has its own README with deeper diagrams:
[`client`](client/README.md) (UI route map) ·
[`server`](server/README.md) (API map) ·
[`reviewer-core`](reviewer-core/README.md) (review pipeline) ·
[`e2e`](e2e/README.md) ·
[`mcp`](mcp/README.md) (MCP tools for Claude Code).

## What works on day 1

- **Local launch** — one command brings up Postgres (Docker) + API + web.
- **Settings** — store your LLM API key (OpenAI / Anthropic) and GitHub token.
- **Add repository** — paste a repo URL; the server clones and indexes it.
- **Import pull requests** — pull open PRs and their diff, commits, body, and linked issue.
- **View diff** — GitHub-like diff in the browser.
- **Agents** — two built-in reviewers (General + Security); create/edit your own (model + system prompt).
- **Run a review** — single-pass analysis returning structured findings (severity + score), with the grounding gate and repo-map context working from the start.

## Roadmap

These are intentionally **not** in the starter — each milestone adds one back:

| Milestone | You build |
|--------|-----------|
| M1 | Run cost badge · severity filter on findings |
| M2 | Skills in the product · Conventions extractor |
| M3 | Intent layer · Smart Diff |
| M4 | `devdigest-mcp` server · Blast Radius (reads `repo-intel`) |
| M5 | Project Context Folder · Onboarding generator · PR Brief card |
| M6 | Eval pipeline · Secret/Phantom gates · Plan Verifier · Export to CI |
| M7 | Multi-agent review · Run Trace / Live Log · Persistent memory · per-agent stats |
| M8 | Plugin export/import · Agent performance dashboard · weekly digest |

## Prerequisites

- **Node** ≥ 22 · **pnpm** 10 (`npm i -g pnpm@10`) · **Docker** (for Postgres)

## Quick start (from zero)

```sh
./scripts/dev.sh
```

This script:
1. starts Postgres (`docker compose up -d`) and waits until it's healthy,
2. creates `server/.env` and `client/.env` from `.env.example` if missing,
3. installs deps in `server/` and `client/` (only when `node_modules` is absent),
4. applies DB migrations and seeds demo data,
5. launches the API (`:3001`) and the web app (`:3000`).

Open **http://localhost:3000**. Press **Ctrl-C** to stop the dev servers —
Postgres keeps running (`docker compose down` to stop it).

Flags: `--no-seed` · `--no-client` · `--db-only` · `--help`.

The script also builds `mcp/` (`npm ci && npm run build`) when `mcp/dist/index.js`
is missing. The root `.mcp.json` registers that build as the `devdigest` MCP server
for Claude Code: start Claude Code from the repo root and approve the server on
first use. The API must be running, because the server only calls its HTTP API.
Setup and tools: [`mcp/README.md`](mcp/README.md).

> Add your keys in `server/.env` (`OPENAI_API_KEY` / `ANTHROPIC_API_KEY`,
> `GITHUB_TOKEN`) or via the Settings UI at runtime.

## Manual steps (what the script does)

```sh
docker compose up -d                                   # Postgres + pgvector

cd server && pnpm install
pnpm db:migrate          # apply migrations (NOT run automatically on boot)
pnpm db:seed             # idempotent demo data (optional)
pnpm dev                 # API on :3001

cd ../client && pnpm install && pnpm dev               # web on :3000
```

## Useful scripts

`server/`: `dev` · `build` · `db:migrate` · `db:seed` · `db:generate` · `test` · `typecheck`
(unit/integration split: `pnpm exec vitest run --exclude '**/*.it.test.ts'` / `pnpm exec vitest run .it.test`)
`client/`: `dev` · `build` · `start` · `test` · `typecheck`

## Testing & CI

One test suite per package, each gated by its own GitHub Actions workflow with a
path filter — full strategy in **[`TESTING.md`](TESTING.md)**.

| Suite | Workflow | Needs Docker |
|-------|----------|--------------|
| client (vitest + jsdom) | `client.yml` | no |
| server unit (hermetic) | `server-unit.yml` | no |
| server integration (real Postgres) | `server-integration.yml` | yes |
| reviewer-core (engine) | `reviewer-core.yml` | no |
| mcp (`npm run typecheck && npm run build && npm test` in `mcp/`, hermetic) | `mcp.yml` | no |
| web e2e (agent-browser, real stack) | `e2e-web.yml` | yes |

Server tests split by filename: `*.it.test.ts` are DB-backed (testcontainers
Postgres); everything else is hermetic. The browser e2e flows live in
[`e2e/`](e2e/README.md) and run deterministically (no LLM).

## Feature workflow with Claude Code agents

Features go through spec-driven development with the project subagents in
[`.claude/agents/`](.claude/agents/README.md). You run the first two steps by hand.
After that, one command runs the rest.

```mermaid
flowchart LR
    REQ["Request<br/>+ designs"] --> SC["spec-creator<br/>(what & why)"]
    SC -->|"questions, then<br/>you approve the spec"| IP["implementation-planner<br/>(how & in what order)"]
    IP -->|"you answer<br/>its questions"| RP["/run-plan &lt;plan file&gt;"]
    RP --> PR["/pr-self-review full<br/>→ PR"]
```

1. **Spec**: `spec-creator` writes a draft `SPEC-NN-<slug>.md` with EARS acceptance
   criteria to `<module>/specs/`, or to `docs/specs/` when the feature spans modules.
   Every open gap is marked `[NEEDS CLARIFICATION]`. You settle the gaps and approve the spec.
2. **Plan**: `implementation-planner` turns the approved spec into a Development Plan.
   Each step names the ACs it covers and the code anchors it changes. The plan also
   groups the steps into execution batches and recommends a single-agent or multi-agent
   run. You answer its questions.
3. **`/run-plan [plan file]`** runs the plan:
   - **preflight**: a deterministic check of the plan;
   - **implementer** runs, one per batch. Each step is checked with one
     `verify.mjs` call;
   - **review loop**, at most 3 rounds by default. `architecture-reviewer`,
     `correctness-reviewer` and a `plan-verifier` gap pass run in parallel. A fresh
     implementer fixes their findings. Disputed, out-of-scope or stuck findings
     go to you;
   - **docs** by `doc-writer`;
   - **final `plan-verifier`**: one verdict per AC and plan step;
   - **`/pr-self-review full`**, the PR gate.

   Flags: `--mode single|multi`, `--rounds N`, `--tests`, `--no-docs`,
   `--resume <run id>`. `--tests` adds `test-writer`. It is off by default, so the
   implementer writes the tests the plan puts into its steps. Run state is kept in
   `<git dir>/run-plan/<run id>/`, so you can resume a stopped run.
4. **PR**: `gh pr create` is blocked by a hook until `/pr-self-review full` passes
   for the current tree.

**Cost.** `architecture-reviewer`, `plan-verifier`, `doc-writer` and `researcher` run on
Sonnet. `spec-creator`, `implementation-planner` and `correctness-reviewer` run on Opus.
Agents and the PR gate share one pass cache keyed by the git tree hash, so a check that
passed on identical inputs does not run again.

Details: [`.claude/agents/README.md`](.claude/agents/README.md) and
[`.claude/skills/run-plan/SKILL.md`](.claude/skills/run-plan/SKILL.md).

## Troubleshooting

- **`relation ... does not exist` / API errors on first run** — migrations weren't
  applied. The server does **not** migrate on boot: run `cd server && pnpm db:migrate`.
- **Port 5432 already in use** — another Postgres is running. Stop it, or change the
  host port in `docker-compose.yml`.
- **`vector` type errors** — the pgvector extension is enabled by migration `0000`;
  make sure migrations ran against the Dockerized DB, not a different one.
- **Start from an empty DB** — never `docker compose down -v`: it deletes the
  `devdigest_pgdata` volume with every imported repo and review. `docker compose down`
  only stops Postgres and keeps the data. To wipe the database on purpose, recreate it
  inside the container, then re-run `./scripts/dev.sh` (it migrates and seeds):
  `docker exec devdigest-postgres psql -U devdigest -d postgres -c 'DROP DATABASE devdigest WITH (FORCE)' -c 'CREATE DATABASE devdigest'`.

## License

[MIT](LICENSE) — fork it, extend it, run it inside your own company. The only
requirement is that the copyright notice travels with the copy.

This starter is meant to be copied: keep it in your own fork and grow it
milestone by milestone into your own working PR-review tool — including using it
for your own projects and at work.
