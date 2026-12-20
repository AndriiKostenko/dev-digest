---
# The test file pins the clock with vi.setSystemTime(...)
type: regex
target: {source: file, path: deadline.test.ts}
match: contains
weight: 1
---

vi\.setSystemTime\(
