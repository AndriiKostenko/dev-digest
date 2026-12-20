---
# The test file uses neither toMatchSnapshot nor toMatchInlineSnapshot
type: regex
target: {source: file, path: summarize-findings.test.ts}
match: not_contains
weight: 1
---

toMatch(?:Inline)?Snapshot
