---
# Calls vi.useRealTimers() inside afterEach
type: regex
target: {source: file, path: stale-review.test.ts}
match: contains
weight: 1
---

afterEach\(\s*(?:async\s*)?\(\)\s*=>\s*(?:\{[^}]*)?vi\.useRealTimers\(
