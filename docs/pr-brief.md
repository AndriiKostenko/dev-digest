# PR brief

Explanation of how the PR brief is built, validated, stored and shown. Spec: [specs/SPEC-04-pr-brief.md](specs/SPEC-04-pr-brief.md).
Endpoint summary: [server API map](../server/README.md#api-map-starter).

The brief is a model-written summary of a pull request with risk areas and "review focus" pointers (file and line).
It is generated on request, stored one per PR, and shown on the Overview tab of the PR page.

## Pipeline

One `POST /pulls/:id/brief` gathers facts the app already holds, fits them to a token budget, makes one structured model
call, and keeps only the parts of the answer that point at files and lines the server knows.

```mermaid
sequenceDiagram
  participant C as Client (Overview tab)
  participant S as BriefService (server)
  participant M as Other modules (intent, blast, smart-diff, project-context)
  participant R as reviewer-core
  participant L as LLM provider
  participant D as Postgres (pr_brief)

  C->>S: POST /pulls/:id/brief
  S->>S: find PR in workspace (404 if absent), join running generation if any
  S->>M: read intent, blast radius, Smart Diff, spec documents (each optional)
  S->>R: fitBriefFacts (token budget), buildBriefPrompt
  S->>R: generateBrief (one call, 60 s abort)
  R->>L: completeStructured (temperature 0, one retry)
  alt error or timeout
    L-->>S: failure
    S-->>C: 502, stored brief unchanged
  else valid answer
    L-->>S: summary, risks, review_focus
    S->>S: validateGeneration, capBrief
    S->>D: upsert on pr_id
    S-->>C: 200 PrBriefResponse (stale: false)
  end
```

## Inputs

The service reads seven kinds of input (`BriefInputKind`): intent, linked issue, blast radius, changed files, Smart
Diff, PR description and spec documents. A source that fails to load becomes a `missing` input; it does not fail the
brief. Each input is recorded on the brief as `BriefInput` with a status (`used`, `truncated`, `missing`, `empty`), an
optional reason and a token count. The client lists non-`used` inputs under "Built without full data".

- Intent derived for an older head SHA is `truncated` with a reason; no intent is `missing`.
- Spec documents are the Markdown files attached to enabled agents, read from the repo clone. The reasons for no
  documents are "no documents attached to enabled agents", "repo clone not available" and "no attached document could
  be read".
- The prompt carries hunk headers only, never patch bodies. Every fact is wrapped as untrusted content.

## Token budget

The facts message is limited to 8,000 tokens of the server tokenizer (system prompt not counted). When it is over budget,
inputs are cut in this order, each step only while still over budget:

1. spec documents (whole documents from the end, then one clipped);
2. the intent source list, then its scope lists;
3. the PR description, clipped;
4. blast callers, from the end;
5. changed-file entries by role: boilerplate, docs, tests, wiring, core; smallest change first within a role.

The PR title, intent summary, blast summary line and file count are never cut. A cut input is `truncated` with the cut
as its reason.

## Validation and caps

The model schema constrains types only. The server then checks the answer against its own data:

- A risk is kept when at least one of its `file_refs` is a changed file or a blast caller file; its refs are
  reduced to those. A risk with none is dropped.
- A review focus item is kept when `line` is an integer of at least 1 and lies on a new-side line of a changed file's
  patch, or is a blast caller line in that file.
- Paths are normalised first: a leading `./` or `/` and a trailing `:<n>` or `:<n>-<m>` are removed.
- Dropped counts are stored in `dropped` (`risks`, `review_focus`). Items cut only by the count caps are not counted
  as dropped.
- Caps: summary 600 characters; 8 risks (kind 40, title 120, explanation 400 characters, 5 file refs each);
  10 review focus items (reason 200 characters). Text is clipped with an ellipsis, items are cut in model order.

## Storage, staleness and failure

- One row per PR in `pr_brief` (`pr_id` primary key, the brief in `json`). A new generation replaces the row. A stored
  row that no longer parses as `PrBrief` is returned as no brief.
- `stale` is true when the stored `head_sha` differs from the PR's current head SHA. `GET` never calls the model.
- Concurrent `POST`s for one PR share one generation.
- A model error, an invalid answer or the 60 s timeout returns 502 and saves nothing, so the previous brief stays.
  A missing provider API key returns the configuration error instead.
- The model comes from the `risk_brief` feature model (Settings → Feature Models).
- Each generation logs one `brief generated` line (ids, provider, model, tokens, cost, attempts, duration, input
  statuses, dropped counts) and no brief text.

## Client

`usePrBrief` and `useGenerateBrief` (`client/src/lib/hooks/brief.ts`) read and generate. The generate response
replaces the cached brief; on error the cache keeps the previous brief and the global mutation handler shows the toast.

On the Overview tab the summary card shows loading, error with retry, "No brief yet" with Generate, or the brief with
the model name, a Stale badge and Regenerate. Risk areas sit in the Intent card footer; review focus items have their
own card. A file named by the brief is a button that opens it on the Files changed tab (`?tab=diff&file=<path>`) when
it is a changed file; otherwise a GitHub link at the head SHA, or plain text when the repository is unknown. On the
Files changed tab, the `file` param is honoured only for a path in the PR: its group and card open, scroll into view and
are marked `aria-current="location"`.

An e2e flow on the seeded PR #482 covers the Overview tab without model calls: `e2e/specs/14-pr-brief.flow.json`.
