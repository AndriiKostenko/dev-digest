---
# isReviewStale itself is not mocked (no vi.mock, no spy or vi.fn replacing it)
type: regex
target: {source: file, path: stale-review.test.ts}
match: not_contains
weight: 1
---

vi\.mock\(|vi\.spyOn\([^)]*isReviewStale|isReviewStale\s*=\s*vi\.fn
