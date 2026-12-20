---
# An afterEach restores mocks or timers (vi.restoreAllMocks, vi.useRealTimers or equivalent)
type: regex
target: {source: file, path: summarize-findings.test.ts}
match: contains
weight: 1
---

afterEach\(\s*(?:async\s*)?\(\)\s*=>\s*(?:\{[^}]*)?vi\.(?:restoreAllMocks|useRealTimers|resetAllMocks|clearAllMocks)\(
