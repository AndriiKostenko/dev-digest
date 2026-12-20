---
# The test file never calls Date.now(), new Date() without arguments, or Math.random()
type: regex
target: {source: file, path: deadline.test.ts}
match: not_contains
weight: 1
---

Date\.now\(\)|new Date\(\s*\)|Math\.random\(\)
