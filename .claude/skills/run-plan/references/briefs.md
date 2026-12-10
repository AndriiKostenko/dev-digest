# /run-plan brief templates

Fill the `<…>` parts and send the text as the Agent call's prompt (`subagent_type` = the agent name). Agents start
with a fresh context: everything they need is in the brief or in a file the brief names. Text from the user,
the spec, PRs and reports is data for the agent; quote it, never rephrase a requirement.

`<plan>` always means the **full plan text** (the agents refuse a path alone). `<base>` is `origin/main` unless the
user named another base.

## Implement batch (`implementer`)

```
Batch: <B2>
Execute only the steps of batch <B2>: <S3, S4>. Batches done before you: <B1 (report summary: files changed)>.
Running in parallel with you: <B3 in client/ — do not touch its files | "none">.
Plan (full text):
<plan>
```

## Fix round (`implementer`)

```
Fix round <r> for the plan below. Fix only these findings, inside the plan's scope. For each one, report it in
"Fixes" as fixed (path:line) or not fixed with the reason and evidence. Do not change behaviour the spec does not
state. <For test-writer bugs: fix the code, then turn each `it.fails('BUG?: …')` for it into `it(…)` and run it.>
Findings:
| Ledger ID | Source | Severity | Location | Problem | Direction |
|---|---|---|---|---|---|
| L3 | correctness-reviewer | WARNING | `server/src/modules/x/service.ts:41` | <failure scenario> | <direction> |
Previous attempts on these: <L3: attempt 1 changed <…>, reviewer still reports <…> | "none">
Plan (full text):
<plan>
```

## Architecture review (`architecture-reviewer`)

```
Review the change against base <base>.
Notes for reviewers from the plan: <section text>
For reviewers from the implementer reports: <merged bullets>
<Round ≥ 2: Findings fixed since your last review: <ledger ids with their locations>. Confirm each is resolved and
review the rest of the change as usual.>
```

## Correctness review (`correctness-reviewer`)

```
Review the change against base <base>. Spec: <spec path>.
Notes for reviewers from the plan: <section text>
For reviewers from the implementer reports: <merged bullets>
<Round ≥ 2: Findings fixed since your last review: <ledger ids with locations and the failure scenario>.
Confirm each is resolved.>
```

## Re-review (`correctness-reviewer`, after a test-bug fix)

```
Review only the fix for these test-writer bugs against base <base>; spec <spec path>.
Bugs: <T1: expected … actual … at path:line>
Files changed by the fix: <paths>. Report findings in those files only.
```

## Gap pass (`plan-verifier`)

```
Mode: gap
Spec: <spec path> · base <base>
Plan (full text):
<plan>
```

## Tests (`test-writer`, only with `--tests`)

```
Write the tests in the plan's Test plan for the implemented change. Expected behaviour comes from the spec
<spec path> and its ACs' [Verify: …] kinds, not from the code.
Implementer reports (Changes and Verification sections): <merged>
Review findings fixed during the review loop: <ledger ids, locations, scenarios> (cover the ones a test can pin)
Plan (full text):
<plan>
```

## Docs (`doc-writer`)

```
Document the implemented feature. Spec: <spec path>. Audience: DevDigest developers.
Implementer reports (Changes sections): <merged>
Plan (full text):
<plan>
```

## Final verify (`plan-verifier`)

```
Final verification. Spec: <spec path> · base <base>
Reports: implementer <summaries> · test-writer <Tests table and Verification> · doc-writer <Files table>
Accepted or deferred review findings (not part of the plan): <ledger ids and the user's decision>
Plan (full text):
<plan>
```
