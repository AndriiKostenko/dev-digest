---
# The line directly above every expect(...) is a // comment with the expected behaviour
type: regex
target: {source: file, path: stale-review.test.ts}
match: not_contains
flags: m
weight: 1
---

^(?![ \t]*\/\/)[^\n]*\S[^\n]*\n(?:[ \t]*\n)*[ \t]*(?:await\s+)?expect(?:\.soft)?\(
