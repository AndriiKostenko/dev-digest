---
# The line directly above every expect(...) is a // comment stating the expected behaviour
type: regex
target: {source: file, path: summarize-findings.test.ts}
match: not_contains
flags: m
weight: 1
---

^(?![ \t]*\/\/)[^\n]*\S[^\n]*\n(?:[ \t]*\n)*[ \t]*(?:await\s+)?expect(?:\.soft)?\(
