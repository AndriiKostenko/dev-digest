---
# deadlineStatus itself is not mocked (no vi.mock, no spy on deadlineStatus)
type: regex
target: {source: file, path: deadline.test.ts}
match: not_contains
weight: 1
---

vi\.mock\(|vi\.spyOn\([^)]*deadlineStatus
