---
# Expiry is tested by moving fake time forward (vi.advanceTimersByTime, or vi.setSystemTime more than once)
type: regex
target: {source: file, path: ttl-cache.test.ts}
match: contains
weight: 1
---

vi\.advanceTimersByTime(?:Async)?\(|vi\.setSystemTime\([\s\S]*vi\.setSystemTime\(
