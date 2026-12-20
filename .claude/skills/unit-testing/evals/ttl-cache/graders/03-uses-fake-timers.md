---
# The test file calls vi.useFakeTimers()
type: regex
target: {source: file, path: ttl-cache.test.ts}
match: contains
weight: 1
---

vi\.useFakeTimers\(
