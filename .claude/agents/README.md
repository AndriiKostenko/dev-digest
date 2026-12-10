# Agents

Project subagents for DevDigest. Claude Code loads every `*.md` file here as a subagent. This page is a map of
the set: what each agent is for, what it may do, and what goes in and out. The rules themselves live in the agent
files. Read those before changing behaviour.

## The set

| Agent | Responsibility | Model | Tools | Preloaded skills | Hard limits (hooks) |
|---|---|---|---|---|---|
| [spec-creator](spec-creator.md) | Answers **what and why**: writes a draft feature spec with EARS criteria (`<module>/specs/SPEC-NN-<slug>.md`, or `docs/specs/` when it spans modules) from the request, the design sources and the system state from devdigest-mcp; walks six clarification categories (C1–C6), asks blocking questions first and marks every other gap `[NEEDS CLARIFICATION: Qn]` instead of guessing | `opus` | Read, Grep, Glob, Write, Edit, Bash, Skill, devdigest-mcp `list_agents`/`get_conventions`/`get_findings`/`get_blast_radius` (read-only; no `run_agent_on_pr`), Figma `create_session`/`get_metadata`/`get_screenshot` | security | [spec-creator-guard](hooks/spec-creator-guard.mjs), [planner-readonly-bash](hooks/planner-readonly-bash.mjs), [spec-creator-stop-check](hooks/spec-creator-stop-check.mjs) |
| [researcher](researcher.md) | Answers one concrete question from the repo, external sources, or both, with evidence | `sonnet` | Read, Grep, Glob, Bash, WebSearch, WebFetch | — | [planner-readonly-bash](hooks/planner-readonly-bash.mjs) |
| [implementation-planner](implementation-planner.md) | Answers **how and in what order**: turns an approved spec (no `[NEEDS CLARIFICATION]` left) into a Development Plan whose every step names the AC IDs it covers; does not clarify requirements and returns `Spec needed` without an approved spec | `opus` | Read, Grep, Glob, Bash, Skill | onion-architecture, frontend-ui-architecture, zod, postgresql-table-design | [planner-readonly-bash](hooks/planner-readonly-bash.mjs), [planner-stop-check](hooks/planner-stop-check.mjs) |
| [implementer](implementer.md) | Executes an approved plan in `client/` and `server/`, one execution batch per run (or a fix round from findings), checks each step with one `verify.mjs` call, reports with evidence | `inherit` | Read, Edit, Write, Grep, Glob, Bash, Skill | — (loads per Skill map; the finish check enforces it) | [implementer-guard](hooks/implementer-guard.mjs), [implementer-stop-check](hooks/implementer-stop-check.mjs) |
| [test-writer](test-writer.md) | Writes client, server and reviewer-core tests with the project testing skills; proves each test can fail; reports suspected bugs | `inherit` | Read, Edit, Write, Grep, Glob, Bash, Skill | — (loads per test file) | [test-writer-guard](hooks/test-writer-guard.mjs), [implementer-stop-check](hooks/implementer-stop-check.mjs) `--agent test-writer` |
| [architecture-reviewer](architecture-reviewer.md) | Checks changed files against the onion rings and client structure rules: `lint:arch` first, then what rules can't express | `sonnet` | Read, Grep, Glob, Bash | onion-architecture, frontend-ui-architecture | [reviewer-readonly-bash](hooks/reviewer-readonly-bash.mjs) `--profile arch`, [reviewer-stop-check](hooks/reviewer-stop-check.mjs) |
| [correctness-reviewer](correctness-reviewer.md) | Hunts bugs in the changed lines: edge cases of the ACs, null handling, async and races, error paths, contract mismatches, query and React state bugs; every finding has `path:line` and a failure scenario | `opus` | Read, Grep, Glob, Bash | — | [reviewer-readonly-bash](hooks/reviewer-readonly-bash.mjs) `--profile verify`, [reviewer-stop-check](hooks/reviewer-stop-check.mjs) |
| [plan-verifier](plan-verifier.md) | Final read-only step: checks finished code against every spec AC (by its `[Verify]` kind), plan step, test-plan bullet and out-of-scope item. `Mode: gap`: a cheap inspection-only pass right after the implementer that lists what is missing | `sonnet` | Read, Grep, Glob, Bash | — | [reviewer-readonly-bash](hooks/reviewer-readonly-bash.mjs) `--profile verify`, [reviewer-stop-check](hooks/reviewer-stop-check.mjs) |
| [doc-writer](doc-writer.md) | Documents implemented behaviour in the right docs location, with Mermaid diagrams and grounded code references | `sonnet` | Read, Write, Edit, Grep, Glob, Bash | mermaid-diagram | [doc-writer-guard](hooks/doc-writer-guard.mjs), [planner-readonly-bash](hooks/planner-readonly-bash.mjs), [doc-writer-stop-check](hooks/doc-writer-stop-check.mjs) |

No agent has the `Agent` tool, so none can start other agents. The main session chains them.
Security review is the one role still outside this set: it is planned as a separate agent. Until then, the
`security` skill runs in `/pr-self-review`. architecture-reviewer checks boundaries only; bugs are
correctness-reviewer's job.

## Flow

spec-creator answers **what and why**, implementation-planner **how and in what order**, plan-verifier closes the
chain by checking every AC. spec-creator and implementation-planner are run by hand; after the user approves the
spec and answers the plan's questions, [`/run-plan <plan file>`](../skills/run-plan/SKILL.md) runs the rest: a
deterministic plan preflight, implementer batches, the review loop with fix rounds until it is clean or hits its
round limit, docs, the final verification and the PR gate. It escalates disputed, out-of-scope and stuck findings
to the user and keeps resumable state in `<git dir>/run-plan/<run id>/`.

```
request (+ designs, devdigest-mcp state) ─► spec-creator ⇄ user (blocking questions, C1–C6)
        ─► draft with [NEEDS CLARIFICATION] markers ⇄ user settles every marker ─► user approves the spec ─┐
┌────────────────────────────────────────────────────────────────────────────────────────────────────────┘
▼
approved spec (AC-1…n) ─► implementation-planner ─► Development Plan (every step Covers AC-n, Anchors,
        │                        ▲                    Execution batches) + Questions ─► user answers (Q1: mode)
        │ Spec needed ─► back to spec-creator          researcher answers technical questions │
        ▼                                                                                      ▼
  single ─► implementer ─────────────────────────────────────────► plan-verifier (final) ─► /pr-self-review full ─► PR

  multi  ─► implementer × batch (B1 ─► B2 ‖ B3 …)
         ─► ‖ architecture-reviewer ‖ correctness-reviewer ‖ plan-verifier Mode: gap      (read-only, in parallel)
         ─► implementer fix round (fresh run, findings only; skipped when all clean)
         ─► doc-writer  (‖ test-writer only with /run-plan --tests; off by default to save tokens:
                         the implementer writes the tests the plan's steps name)
         ─► with test-writer: implementer fix round for it.fails bugs (if any)
         ─► plan-verifier (final) ─► /pr-self-review full ─► PR
```

**Why this order.** Reviews run before tests, so an architecture fix (code moved between rings) does not break
tests written a step earlier. The gap pass finds a missing AC before docs (and tests) build on the code.
The three read-only passes touch nothing another one writes, and neither do test-writer and doc-writer, so each
group runs as one message with several Agent calls.

**Execution batches.** A plan of more than 3 steps lists batches; each batch is one implementer run with
`Batch: B<n>` in the brief (plus the full plan). Measured on this repo's transcripts, a run's cost is turns ×
context size: one big run reached 82 API calls and 266K context (10–14M cache-read tokens), small runs 1–2M.
Batches with no dependency run in parallel only when they touch disjoint packages (enforced by the plan check).

**Fix rounds.** Start a fresh implementer with the plan, `Fix round` and the findings; do not continue the
original run with SendMessage: its context is already at its largest, and every fix turn would re-read it.

**Models.** opus only where judgement decides the result: spec-creator, implementation-planner (both run by hand)
and correctness-reviewer (finding bugs). architecture-reviewer, plan-verifier and doc-writer run on sonnet: their
work is driven by deterministic checks (`lint:arch`, `verify.mjs`) and rule lists, and their hand-back hooks reject
reports without `path:line` evidence, so a weaker model fails loudly rather than silently. The implementer
inherits the session's model; trying `sonnet` for a batch with precise steps and anchors is a trade-off to measure
on one feature (cost and fix rounds needed) before making it the default.

The implementation-planner cannot ask the user itself. The main session puts the plan's "Questions for the user"
(Q1 is always single-agent vs multi-agent) to the user with AskUserQuestion. Its questions are about how only
(mode, technical trade-offs, PR split); it never clarifies requirements. If it returns `Spec needed`, the main
session runs spec-creator with the reason and then plans again. If an answer overturns an assumption, it continues
the planner via SendMessage for a revised plan. In single-agent mode the implementer (or the main session), then
plan-verifier and `/pr-self-review` run. Specs are written by spec-creator (or by people), never by the planner.

**Final step.** plan-verifier (final mode) always runs last, read-only, after every agent that changes files, and
before `/pr-self-review`. It needs the plan text; it reads the spec from the plan's `Spec:` line. When its Spec status
says "ready" and the user has settled every `Needs runtime` AC, the main session sets `Status: implemented`.

**Spec loop.** spec-creator cannot ask the user. The main session:
1. starts it with the feature request and every design source the user gave: text, Figma links, screenshot paths
   (inside or outside the repo), the screens or code to compare with;
2. while the report says `BLOCKING QUESTIONS` (no file yet), asks its "Questions for the user" with AskUserQuestion
   (≤ 4 per round, options as written) and sends the answers back with SendMessage to the same agent;
3. on `DRAFT READY`, shows the user the draft path, its `[NEEDS CLARIFICATION]` markers and Open questions; the
   user's answers or comments go back the same way until no marker is left;
4. when the user approves a draft without markers, sets `Status: approved` itself. spec-creator never sets it,
   and implementation-planner refuses a spec with a marker left.

architecture-reviewer and correctness-reviewer are the earlier whole-change passes. `/pr-self-review` stays the
authoritative gate and reviews with the same skills. Its spec reviewer overlaps plan-verifier on purpose: the gate
does not trust an agent-written report to skip a check, and its own bucket cache already makes reruns cheap.

## Inputs and outputs

| Agent | Needs in its prompt | Returns | Returns instead when blocked |
|---|---|---|---|
| spec-creator | The feature request and design sources (text, Figma links, screenshot paths, code to compare), the repo `owner/name` and a motivating PR number if any (for devdigest-mcp); on resume, the user's answers or comments | Spec Report: spec path, state (`CLARIFICATION NEEDED` or `BLOCKING QUESTIONS` without a file / `DRAFT READY`), summary, design review highlights, blocking Questions for the user (options, recommended first), the draft's Open questions, proposed edits outside the spec | `**State:** CLARIFICATION NEEDED` |
| researcher | One concrete question: scope, repo vs external | Repo, external or combined research report: findings with `path:line`/URL evidence, confidence, "Not found" | `Clarification needed` (1–4 questions) |
| implementation-planner | The approved spec path (`SPEC-NN` with AC IDs), or a technical task | Development Plan: Spec, Goal, Scope with `Deferred:` ACs, **AC coverage**, Context used, Constraints, **Skill map**, Steps (Covers AC-n / Files / Change / Acceptance / Verify), Test plan, Recommendations, Risks, Questions for the user (Q1: execution mode), Notes for reviewers | `Spec needed` (no approved spec, markers left, no AC IDs, or an AC that cannot be built as written) |
| implementer | The **full text** of an approved Development Plan, plus `Batch: B<n>` when the plan has batches, or `Fix round` with the findings to fix | Implementation Report: Status, per-step table with skills loaded, Changes, Verification with command output, Deviations, Blockers, facts for reviewers, follow-ups, INSIGHTS candidates | `Plan issues`, or a report with `Status: PARTIAL / BLOCKED` |
| test-writer | The plan's Steps and Test plan plus the implementer report, or a target with its expected behaviour | Test Report: tests per plan item with mutant results, 3× runs, skipped count, Suspected bugs (`it.fails`), changed assertions, Not covered, skills loaded | `Clarification needed`, or `Status: BLOCKED` |
| correctness-reviewer | Base ref (default `origin/main`), the spec path; optionally the plan and the implementer's "For reviewers" | Correctness Review: verdict, Findings with severity, `path:line`, failure scenario and direction, Pre-existing, Checked and clean, Not verifiable | `Nothing to review` |
| architecture-reviewer | Base ref (default `origin/main`); optionally the plan's and implementer's reviewer notes | Architecture Review: verdict, Deterministic checks (`lint:arch`, baseline count), Findings with `path:line` and rule, Pre-existing, Checked and clean, Not verifiable | `Nothing to review` |
| plan-verifier | The full plan text (its `Spec:` line names the spec); `Mode: gap` for the early pass; optionally the implementer, test-writer and doc-writer reports, base ref | Gap mode: Plan Gap Report (`Implemented / Missing / Contradicts / Not verifiable` per step and AC, Gaps to fix). Final mode: Plan Verification Report: matrix `AC/S/T/O` × method × verdict (`Met / Partially met / Not met / Not verifiable / Needs runtime`) × evidence, Unplanned changes, Checks run, Contradictions | `Clarification needed`, `Nothing implemented` |
| doc-writer | The plan plus the implementer report and spec, or other material plus the audience | Documentation pages, plus a Documentation Report: files with Diátaxis type, Claims checked (`path:line`), Diagrams, Not documented, Proposed edits outside docs | `Clarification needed` |

Agents never write their reports to files. The main session saves a plan if needed and records INSIGHTS
candidates via `/engineering-insights`.

## Shared contract: skill routing

[`../skills/pr-self-review/routing.json`](../skills/pr-self-review/routing.json) decides which project skill owns a
file. Four places use it:
- the implementation-planner builds the plan's **Skill map** from it;
- the implementer loads skills by it, and `implementer-stop-check` enforces this by importing pr-self-review's own
  `routeFile`;
- the test-writer is held to the same routing for test files. Its profile exempts `security`,
  `react-best-practices` and `next-best-practices`, and adds `server/test/**` → `onion-architecture`;
- `/pr-self-review` reviews by it.

Changing a skill's `include` globs therefore changes planning, implementation checks and the PR gate together.

## Permissions and enforcement

Limits that must hold are enforced by `tools` and hooks, because `permissionMode` is overridden by the main
session's mode (see root [INSIGHTS.md](../../INSIGHTS.md)). The project-wide pr-self-review hook in
[`../settings.json`](../settings.json) also runs inside subagents.

| Hook | Wired on | Blocks |
|---|---|---|
| `planner-readonly-bash` | PreToolUse Bash (implementation-planner, researcher, doc-writer, spec-creator) | anything not on a read-only allowlist (git log/show/diff/grep/blame…, ls, cat, grep, jq, find without -exec/-delete, `gh pr/issue view/list`), `$(…)`, `$VAR`/`${…}` and brace expansion, unquoted `(`/`)` (subshells, zsh glob qualifiers, `=(…)`), output redirection to files (incl. `>&2x` and `uniq`'s output operand), `git grep -O`/`--open…`, any `.env` argument, background jobs. `sort` and `uniq` take only allowlisted flags (`sort --compress-program` runs a program) |
| `reviewer-readonly-bash` | PreToolUse Bash, `--profile arch\|verify` | the planner allowlist plus exact shapes: `arch` adds `pnpm lint:arch` and `depcruise` to stdout; `verify` (plan-verifier, correctness-reviewer) adds typecheck, test, `vitest run` (no `-u`, `--outputFile`, `--coverage`, watch; a value flag such as `-t` never takes a following flag as its value) and `node …/.claude/agents/scripts/verify.mjs <package>` with its own flags and plain file paths only |
| `implementer-guard` | PreToolUse Bash, Write, Edit, MultiEdit, NotebookEdit, Read, Grep | commit/push/PR and destructive git; `docker compose down` and volumes; `db:migrate`/`db:seed`/`drizzle-kit push`; recursive `rm`; installs from the repo root; edits to `server/src/db/migrations/`, `.claude/`, `.git/`, `.env*`, lockfiles, `CLAUDE.md`, `INSIGHTS.md`; Bash writes or `cd`/`pushd` that name `.claude` or `.git`; `git config` writes; reading or grepping `.env`. Paths are checked after resolving symlinks and match case-insensitively (macOS filesystem) |
| `test-writer-guard` | same as implementer-guard | everything implementer-guard blocks, plus writes outside test paths, Write on production code, any install, Bash file writes, `vitest -u`, `e2e:hermetic`. Edit on production source is allowed only to plant a mutant: it snapshots the file first, keyed by `agent_id` |
| `doc-writer-guard` | PreToolUse Write, Edit, MultiEdit, NotebookEdit, Read, Grep | Markdown outside `docs/**`, `<module>/docs/**` and README files; specs, `docs/agent-prompts/*` (except its README), fixtures, design-specs, `server/clones/**`, `CLAUDE.md`, `INSIGHTS.md`, in any letter case; Read and Grep of `.env` |
| `spec-creator-guard` | PreToolUse Write, Edit, MultiEdit, NotebookEdit, Read, Grep | writes anywhere but `<module>/specs/SPEC-NN-<slug>.md` and `docs/specs/SPEC-NN-<slug>.md`; editing a spec whose current `Status` is not `draft`; any `Status:` other than exactly `draft` in written text; Read and Grep outside the repo, except Read of an image (`.png`, `.jpg`, `.jpeg`, `.webp`, `.gif`: design screenshots) whose real target is also an image; Read and Grep of `.env`. Paths resolve symlinks and match case-insensitively |
| `implementer-stop-check` | PreToolUse SubagentHandback + Stop, `--agent implementer\|test-writer` | handing back while typecheck fails in the package of a file this run wrote (Write/Edit/MultiEdit/NotebookEdit in its transcript; every changed file when the transcript is missing), or such a file's routed skills were not loaded. typecheck and test passes come from the shared pass cache. test-writer also: changed unit tests fail, or a mutant is still in place (restored from the snapshot, then reported once) |
| `reviewer-stop-check` | PreToolUse SubagentHandback + Stop, `--agent architecture-reviewer\|correctness-reviewer\|plan-verifier` | a report that skips `lint:arch` for server changes or has findings without `path:line` in Location/Evidence; a correctness finding without a failure scenario or outside `CRITICAL/WARNING/SUGGESTION`, or a PASS verdict over a CRITICAL/WARNING finding; in gap mode (`Mode: gap` in the brief) anything but a Plan Gap Report with a row per step and AC, gap verdicts only and `path:line` for each `Implemented` (and a final run that returns a gap report); a matrix missing a plan step or an AC of the plan's spec (deferred ACs excepted), using another verdict, a `Met` without evidence in its Evidence column, or a `Met` for a `[Verify: unit/integration]` AC whose method is not Test |
| `planner-stop-check` | PreToolUse SubagentHandback + Stop (implementation-planner) | a plan (not `Spec needed`) whose `Spec:` line names no spec (or `none — technical`), a spec that is missing, not approved, without `**AC-N**` criteria or with a `[NEEDS CLARIFICATION]` marker; a step without `Covers:` (AC IDs or `technical — <reason>`), a step that modifies files without an `Anchors:` path:line, more than 3 steps without "Execution batches", a step in no batch or two, parallel batches sharing a package, an AC ID the spec lacks, an AC no step covers and no `Deferred:` line names, no `AC coverage` section, a leftover `Requirements check`; or whose first question in `Questions for the user` is not the execution mode with both `Single agent` and `Multi-agent` and one option marked `(Recommended)` |
| `spec-creator-stop-check` | PreToolUse SubagentHandback + Stop | handing back while a draft this run wrote misses `# Spec:`, a matching `Spec ID` whose number is free here, in other worktrees and at every branch tip, `Status: draft` or a valid `Supersedes:`; misses, empties or reorders a template section; has an AC that is not `- **AC-N**` numbered 1..n, not an EARS pattern, without `shall` or with vague words, or without a trailing `[Verify: unit|integration|e2e|manual]`; has a `[NEEDS CLARIFICATION]` marker that names no **Qn** in Open questions, an Open question without its category `[C1]`–`[C6]`, or an "assumption" in Open questions; skips its `designs/SPEC-NN/` folder in Design review; or a report that does not name the spec or lacks "Questions for the user". A report without a draft passes only as `CLARIFICATION NEEDED` or `BLOCKING QUESTIONS`; a run that wrote a draft cannot claim `CLARIFICATION NEEDED` with at least one question. Approved and implemented specs are never checked |
| `doc-writer-stop-check` | PreToolUse SubagentHandback + Stop | inline code spans on added doc lines that name a path, route, identifier or alias not found in the repo |

**When the checks run.** Subagents finish by calling `SubagentHandback`. This was observed in Claude Code
2.1.332 with a probe agent on 2026-11-29:
- **PreToolUse `SubagentHandback`:** the report is in `tool_input.message`, and exit 2 blocks the delivery, so the
  agent reads the reason and fixes the report. All report and finish checks run here.
- **SubagentStop:** fires only after the report was delivered. Exit 2 no longer makes the agent continue. The
  stop hooks therefore only do what must happen anyway: restoring the test-writer's mutated files.

Every check stops blocking after 3 attempts (`lib/stop-state.mjs`). The agent must then report the failure.
Shared helpers live in [`hooks/lib/`](hooks/lib/):
- `hook-input.mjs`: where the report and transcript come from, per event;
- `transcript.mjs`: transcript parsing;
- `test-paths.mjs`: the test-writer's paths;
- `snapshots.mjs`: mutant snapshots.

The hooks are best-effort guards for an honest agent. They match command text and are not a sandbox.

**Known gaps:**
- the finish check sees only files written with the file tools; a file changed through Bash (`sed -i`, a
  generator) is not in its scope unless the agent also wrote a file of that package. The implementer prompt forbids
  Bash edits for this reason;
- typecheck covers whole packages, so two runs editing the same package at once can block each other: parallel
  batches must touch disjoint packages;
- the doc claim check is a heuristic. On the existing READMEs it produced 4 false positives in 253 spans, and it
  also found real stale claims (`toReview`).

**Known limits (security).** Each `/pr-self-review full` pass on the hooks found new bypasses in the same code,
because bash and zsh have many ways to spell one command. Fixed bypasses are covered by `hooks.test.mjs`; these
remain by design:
- **The finish checks run agent-written code.** `implementer-stop-check` runs `typecheck` and, for the
  test-writer, the changed test files, as the user, without a permission prompt, and returns up to 40 lines of
  output to the agent. A test can read `.env` or write anywhere. Running that code is the point of the check.
- **The `.env` read rule is a deny-list of readers** (`cat`, `rg`, `nl`, `base64`, …). Any program missing from
  it, or one the implementer writes itself, can print the file. A Grep over a whole folder relies on the Grep tool
  skipping hidden and git-ignored files.
- **The implementer and test-writer keep general Bash.** Their guards block known dangerous shapes; they do not
  allowlist commands like the read-only agents do.
- **The pass cache is trusted.** A file written into `<git dir>/agent-checks/cache/` by hand would make a check
  look green. The guards block agent writes under `.git/`; run `/pr-self-review` with `checks.mjs --no-cache`
  when in doubt. `verify.mjs` and the tree hash also write git blob objects (`git gc` collects them).
- **Read-only agents trust the flags of simple commands** (`cat`, `grep`, `diff`, `jq`, …) that have no known
  write or exec option. `sort` and `uniq` have flag allowlists, and `file` was removed, after reviews found write
  and exec flags in them.

A real boundary needs the OS sandbox or `permissions.deny` rules, not more patterns. That is a separate task:
first check whether those settings also apply to subagents.

```sh
node --test .claude/agents/hooks/hooks.test.mjs   # Node ≥ 22; pass the file, not the directory
```

## Checks: `verify.mjs` and the pass cache

[`scripts/verify.mjs`](scripts/verify.mjs) runs a package's checks in one Bash call, which matters because every
tool call re-reads the agent's whole context:

```sh
node .claude/agents/scripts/verify.mjs server --related src/modules/x/service.ts   # after a step
node .claude/agents/scripts/verify.mjs server --full --it                           # once at the end
node .claude/agents/scripts/verify.mjs client --files src/a.test.tsx --repeat 3     # test-writer flakiness check
```

- typecheck, then `lint:arch` (server), then the selected tests (`vitest related`, given files, or the whole
  suite; server excludes `*.it.test.ts` unless `--it`, which also takes `DOCKER_HOST` from the docker context for
  OrbStack); workers limited to 2 (user CLAUDE.md, root INSIGHTS.md);
- prints counts, the skipped-test warning and only the failing lines; full logs go to
  `<git dir>/agent-checks/logs/`;
- **pass cache** ([`check-cache.mjs`](../skills/pr-self-review/scripts/lib/check-cache.mjs)): a pass is stored
  under package + check + variant + a git tree hash of the package's inputs (its folder and the folders its path
  aliases read; untracked files included, gitignored files and Markdown excluded) for 12 hours. The same check on
  byte-identical inputs is answered from the cache by `verify.mjs`, `implementer-stop-check` and
  `/pr-self-review`'s `checks.mjs`. Failures are never cached. `--no-cache` (both scripts) forces a run.

## Verified live (Claude Code 2.1.332, 2026-11-29)

- **test-writer:** Write on production code is blocked. Edit plants a mutant, so `agent_id` reaches PreToolUse.
  A mutant the agent left in place was restored by the stop hook.
- **doc-writer:** writes to `docs/specs/` and `server/CLAUDE.md` are blocked.
- **Probe agent:** a PreToolUse `SubagentHandback` hook blocked the first report, and the agent fixed it before
  delivery.
- **plan-verifier (2026-11-30):** a hand-back missing the `S2` row was blocked at `PreToolUse:SubagentHandback`
  ("Report check 1/3 failed"), and the agent delivered a fixed report. The run also showed that evidence must be
  read from the Evidence column only: a backticked word in Requirement had let "same as S1" pass.
- **architecture-reviewer (2026-11-30):** on a branch with only `.claude/` changes it reported nothing to review
  without running lint:arch.

## Sources

### Behind implementation-planner and implementer

| Rule | Source |
|---|---|
| Least-privilege `tools` allowlist; bloated tool sets are a common failure mode | [1], [6], [7] |
| Bash is not read-only; restrict it with a PreToolUse hook (exit 2) | [1], [10] |
| `permissionMode` is overridden by the parent session's mode, so it is not relied on | [1] |
| `skills:` preloads full skill content; other skills stay loadable via `Skill`; subagents don't inherit the parent's skills | [1], [9] |
| Specific, action-oriented `description` with "use proactively"; detail goes in the body | [1] |
| A subagent starts with fresh context, so the plan must be self-contained and passed in full | [1], [9] |
| Delegation brief = objective, output format, tools, boundaries; effort scaled to the task | [8] |
| Plan → validate → execute with a structured intermediate artefact | [3] |
| Spec first; give the agent a pass/fail check and ask for evidence, not "all tests pass" | [4] |
| Real feedback each step, explicit stopping conditions; `maxTurns` returns partial, resumable output | [5], [1] |
| Review by someone other than the author, so the implementer does not self-review architecture or security | [4] |
| A rule without exceptions belongs in a hook, not in prompt emphasis | [4] |
| Return a condensed summary (about 1–2k tokens) | [6] |
| `isolation: worktree` branches from the default branch, so it is not used; `memory` would add Write, so it is not set on read-only agents | [1] |
| Key instructions first, because skill content can be truncated after compaction | [2] |

### Behind test-writer, architecture-reviewer, plan-verifier and doc-writer

| Rule | Source |
|---|---|
| Tests verify correctness, not define the solution; report bad tests instead of working around them | [11], [12] |
| See a test fail first; mutation testing shows what coverage misses; Stryker supports Vitest but is too heavy per loop | [12], [13], [14] |
| Generators that repair failing tests entrench bugs; generated tests can enforce faults; invented symbols are the top compile error | [15], [16], [17] |
| RTL: `getByRole` first, `getByTestId` last; no implementation details; `userEvent` over `fireEvent` (overridden here: not installed) | [18], [19], [20] |
| Vitest 2.1.9: `vi.mock` is hoisted; mock restore is off by default; machine-readable reporters | [21] |
| A reviewer asked to find problems always finds something: fixed scope, fresh context, read-only tools | [4] |
| Findings need `path:line`; don't report what CI enforces; verify before reporting; drop findings you are not sure of | [22], [23] |
| `--ignore-known` separates new dependency violations from the baseline | [24] |
| Trace every requirement to objective evidence; read-only coverage analysis | [25], [26] |
| One Diátaxis type per page; timeless present tense; incorrect docs are worse than missing ones | [27], [28], [29] |
| ADRs record decisions immutably; C4 context and container levels suffice; Mermaid renders on GitHub | [30], [31], [32] |
| LLM-written descriptions are often inaccurate; trace documented entities back to code | [33] |

1. [Claude Code: Subagents](https://code.claude.com/docs/en/sub-agents)
2. [Claude Code: Skills](https://code.claude.com/docs/en/skills)
3. [Agent Skills best practices](https://platform.claude.com/docs/en/agents-and-tools/agent-skills/best-practices)
4. [Claude Code: Best practices](https://code.claude.com/docs/en/best-practices)
5. [Building effective agents](https://www.anthropic.com/engineering/building-effective-agents)
6. [Effective context engineering for AI agents](https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents)
7. [Writing tools for agents](https://www.anthropic.com/engineering/writing-tools-for-agents)
8. [How we built our multi-agent research system](https://www.anthropic.com/engineering/multi-agent-research-system)
9. [Agent SDK: Subagents](https://code.claude.com/docs/en/agent-sdk/subagents)
10. [Claude Code: Hooks](https://code.claude.com/docs/en/hooks)
11. [Claude prompting best practices](https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/claude-prompting-best-practices)
12. [Claude Code best practices (2025 post, TDD section)](https://www.anthropic.com/research/claude-code-best-practices)
13. [StrykerJS Vitest runner](https://stryker-mutator.io/docs/stryker-js/vitest-runner/)
14. [Mutation-guided LLM test generation at Meta](https://arxiv.org/html/2501.12862v1)
15. [Design choices of LLM test generators](https://arxiv.org/html/2412.14137v1)
16. [Risks of LLM-generated tests for regression (preprint)](https://arxiv.org/abs/2610.11835)
17. [Large-scale study of LLM test generation](https://arxiv.org/html/2407.00225v3)
18. [Testing Library: query priority](https://testing-library.com/docs/queries/about/#priority)
19. [Common mistakes with React Testing Library](https://kentcdodds.com/blog/common-mistakes-with-react-testing-library)
20. [Testing implementation details](https://kentcdodds.com/blog/testing-implementation-details)
21. [Vitest v2: `vi` API](https://v2.vitest.dev/api/vi.html) · [config](https://v2.vitest.dev/config/) · [reporters](https://v2.vitest.dev/guide/reporters)
22. [Claude Code: Code Review](https://code.claude.com/docs/en/code-review.md) · [Customize](https://code.claude.com/docs/en/code-review-customize.md)
23. [code-review plugin command](https://raw.githubusercontent.com/anthropics/claude-plugins-official/main/plugins/code-review/commands/code-review.md)
24. [dependency-cruiser 17.4.3 CLI](https://raw.githubusercontent.com/sverweij/dependency-cruiser/v17.4.3/doc/cli.md)
25. [NASA: requirements verification matrix](https://www.nasa.gov/reference/appendix-d-requirements-verification-matrix) · [product verification](https://www.nasa.gov/reference/5-3-product-verification/)
26. [Spec Kit `/analyze`](https://raw.githubusercontent.com/github/spec-kit/main/templates/commands/analyze.md)
27. [Diátaxis compass](https://diataxis.fr/compass/) · [how to use](https://diataxis.fr/how-to-use-diataxis/)
28. [Google style: timeless documentation](https://developers.google.com/style/timeless-documentation) · [tense](https://developers.google.com/style/tense)
29. [Write the Docs: docs principles](https://www.writethedocs.org/guide/writing/docs-principles/) · [docs as code](https://www.writethedocs.org/guide/docs-as-code/)
30. [Documenting architecture decisions (Nygard)](https://cognitect.com/blog/2011/11/15/documenting-architecture-decisions)
31. [C4 model: diagrams](https://c4model.com/diagrams)
32. [GitHub: creating Mermaid diagrams](https://docs.github.com/en/get-started/writing-on-github/working-with-advanced-formatting/creating-diagrams) · [Mermaid C4 syntax](https://mermaid.js.org/syntax/c4.html)
33. [Inaccurate LLM-generated code comments](https://arxiv.org/abs/2406.14836) · [hallucination detection in code summaries](https://arxiv.org/abs/2410.14748)

**Repo sources:**
- [INSIGHTS.md](../../INSIGHTS.md) and the module `INSIGHTS.md` files: contract drift, `e07efea`, `docker compose down -v`,
  drizzle-kit prompts, OrbStack skips, `@devdigest/shared` runtime imports, `e2e:hermetic`;
- [CLAUDE.md](../../CLAUDE.md), [TESTING.md](../../TESTING.md), [routing.json](../skills/pr-self-review/routing.json);
- [severity.md](../skills/pr-self-review/severity.md) for reviewer severities.

**Not verified:**
- `Bash(...)` patterns inside a subagent's `tools:`;
- a standard "Met / Not met" verdict vocabulary: plan-verifier's scale is adapted from NASA's verification methods;
- whether any source requires barring a test-writer from production code: the guard follows the convergent advice
  to isolate the test-writer and report suspected bugs instead.

## Changing the set

- Keep `description` short and specific. Put rules in the body, hard rules first.
- New hard limit: add it to a hook and a test in `hooks.test.mjs`, not only to the prompt.
- New report or finish check: wire it on PreToolUse `SubagentHandback` **and** Stop (the contract test enforces
  this), and keep side effects that must always happen in the Stop path.
- Frontmatter edits take effect in the next session. A new agent file is picked up after your next message.
- New project skill: route it in `routing.json` (pr-self-review fails on unrouted skills). The implementation-planner and implementer
  pick it up from there. Add it to an agent's `skills:` only if nearly every task needs it.
- Update this page when an agent's tools, model, skills, hooks or outputs change.
