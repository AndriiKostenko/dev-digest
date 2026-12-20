---
# No module is mocked with vi.mock, so createTtlCache itself is real
type: regex
target: {source: file, path: ttl-cache.test.ts}
match: not_contains
weight: 1
---

vi\.mock\(
