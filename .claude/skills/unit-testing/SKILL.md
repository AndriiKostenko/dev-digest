---
name: unit-testing
description: "Rules for hermetic unit tests (*.test.ts, Vitest) in DevDigest: fixed clock with fake timers, cleanup after every test, mocks only at I/O boundaries, LLM calls through a fake provider, and no snapshots of dynamic output. Use whenever you write, extend or review a *.test.ts unit test in server/, reviewer-core/ or client/, or are asked to 'write unit tests' for a function, service or hook. Does NOT cover integration tests (*.it.test.ts with real Postgres) or React Testing Library query patterns (use react-testing-library)."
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

## 5. No snapshots of dynamic output

- No `toMatchSnapshot()` / `toMatchInlineSnapshot()` for anything that contains LLM text,
  timestamps or generated ids.
- Use `toMatchObject()` / `toEqual()` with `expect.any(String)`, `expect.any(Number)` or
  `expect.stringMatching(...)` for the dynamic parts.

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
    expect(isExpired(issuedAt, 60 * 60 * 1000)).toBe(true);
  });

  it('treats a token issued 10 minutes ago with a 1-hour TTL as valid', () => {
    const issuedAt = new Date('2026-01-15T11:50:00Z');
    expect(isExpired(issuedAt, 60 * 60 * 1000)).toBe(false);
  });
});
```
