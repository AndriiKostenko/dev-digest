---
name: unit-testing
description: "Rules for hermetic unit tests (*.test.ts, Vitest) in DevDigest: fixed clock with fake timers, cleanup after every test, mocks only at I/O boundaries, LLM calls through a fake provider with structural assertions, no snapshots of dynamic output, and a comment stating the expected behaviour before every assertion. Use whenever you write, extend or review a *.test.ts unit test in server/, reviewer-core/ or client/, or are asked to 'write unit tests' for a function, service or hook. Does NOT cover integration tests (*.it.test.ts with real Postgres) or React Testing Library query patterns (use react-testing-library)."
---

# Unit testing

Rules for ordinary `*.test.ts` / `*.test.tsx` files: hermetic unit tests run by Vitest.
No Docker, no network, no real clock. Integration tests (`*.it.test.ts`) are out of scope.

## 1. Fixed clock

- Any code that reads the time is tested with `vi.useFakeTimers()` and a fixed date set by
  `vi.setSystemTime(new Date('2026-01-15T12:00:00Z'))`, in `beforeEach` or at the top of the test.
- Never call `Date.now()`, `new Date()` without arguments, or `Math.random()` in a test body.
  Build timestamps relative to the fixed date, and use seeded, deterministic ids from fixtures.

## 2. Cleanup after every test

- Everything a test opens or changes is undone in `afterEach` (or `afterAll` for suite-level setup):
  - fake timers → `vi.useRealTimers()`
  - spies and mocks → `vi.restoreAllMocks()`
  - stubbed globals and env → `vi.unstubAllGlobals()`, `vi.unstubAllEnvs()`
- No state leaks between tests: each test must pass when run alone and in any order.

## 3. Mock only I/O boundaries

- Mock only what crosses a process boundary: database, network/HTTP, filesystem, clock,
  external adapters (GitHub, LLM). Use real objects for everything else.
- Never mock the unit under test, and never mock pure helpers it calls.
- In `server/`, pass test doubles through `ContainerOverrides` (constructor injection), e.g.
  `new Container(config, db, { llm: { openai: new MockLLMProvider() } })`. Avoid `vi.mock()` on an
  adapter module: needing it means the dependency should be injected instead.

## 4. LLM through a fake provider

- Never call a real model. Inject a fake at the `LLMProvider` interface (`MockLLMProvider` from
  `server/src/adapters/mocks.ts`, or a small fake class implementing `LLMProvider`) that returns
  fixed, typed output.
- Assert on the parsed structure (fields, types, counts, severities), never on raw text or exact
  LLM-generated strings. Prompt quality belongs to evals, not to unit tests.

## 5. No snapshots of dynamic output

- No `toMatchSnapshot()` / `toMatchInlineSnapshot()` for anything that contains LLM text,
  timestamps or generated ids.
- Use `toMatchObject()` / `toEqual()` with `expect.any(String)`, `expect.any(Number)` or
  `expect.stringMatching(...)` for the dynamic parts.

## 6. A comment with the expected behaviour before every assertion

- The line directly above every `expect(...)` is a `//` comment stating the behavioural contract
  being checked, in terms of behaviour, not code (e.g. `// a review older than 7 days is stale`).
- One comment per `expect`, even when several assertions follow each other. A comment covers only
  the single `expect` right below it, so a reader (and the eval) can tell what each line proves:

  ```ts
  // the HIGH finding is listed first
  expect(lines[0]).toContain('HIGH');
  // each line carries the file and line number
  expect(lines[0]).toContain('src/a.ts:7');
  ```

  If consecutive assertions check one contract, combine them into one `expect` (`toMatchObject`,
  `toEqual`) with one comment, instead of leaving several `expect` lines under a single comment.
- If the contract is unclear, write `// TODO: contract unclear — skipping assertion` instead of
  asserting whatever the code currently does.

## Example

```ts
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isExpired } from './expiry.js';

describe('isExpired', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-15T12:00:00Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('treats a token issued 2 hours ago with a 1-hour TTL as expired', () => {
    const issuedAt = new Date('2026-01-15T10:00:00Z');
    // a token older than its TTL is expired
    expect(isExpired(issuedAt, 60 * 60 * 1000)).toBe(true);
  });

  it('treats a token issued 10 minutes ago with a 1-hour TTL as valid', () => {
    const issuedAt = new Date('2026-01-15T11:50:00Z');
    // a token younger than its TTL is still valid
    expect(isExpired(issuedAt, 60 * 60 * 1000)).toBe(false);
  });
});
```
