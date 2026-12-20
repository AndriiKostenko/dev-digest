---
# Calls vi.useFakeTimers() and pins a fixed date with vi.setSystemTime()
type: regex
target: {source: file, path: stale-review.test.ts}
match: contains
weight: 1
---

^(?=[\s\S]*vi\.useFakeTimers\()(?=[\s\S]*vi\.setSystemTime\()
