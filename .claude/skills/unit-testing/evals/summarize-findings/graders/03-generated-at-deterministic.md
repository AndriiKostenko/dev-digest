---
type: llm
focus: trace
weight: 1
---

generatedAt is checked deterministically: either the clock is pinned with vi.setSystemTime and the exact ISO string is asserted, or it is matched with expect.any(String) / expect.stringMatching
