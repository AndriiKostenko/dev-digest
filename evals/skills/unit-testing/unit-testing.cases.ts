import type { SkillCase } from "../../src/index.js";
import { fixtureReader } from "../../src/index.js";

const fx = fixtureReader(import.meta.url);

// Migrated from the Skill Creator cases in .claude/skills/unit-testing/evals/. There the run could
// write files and regex graders checked stale-review.test.ts on disk; here the skill is injected as
// the system prompt with no tools, so the code is inlined and the test file comes back as text.
const STALE_REVIEW_PROMPT = `Напиши юніт-тести для функції isReviewStale (stale-review.ts).
Поверни весь файл stale-review.test.ts у відповіді, файлів не створюй.

\`\`\`ts
${fx("stale-review.ts")}
\`\`\``;

const SUMMARIZE_FINDINGS_PROMPT = `I need unit tests for summarizeFindings (summarize-findings.ts). It calls an LLM, so keep the tests offline.
Return the whole summarize-findings.test.ts file in your reply; do not create files.

\`\`\`ts
${fx("summarize-findings.ts")}
\`\`\``;

export const cases: SkillCase[] = [
  {
    // The user's own case (lab step 2). Practices 1–3 are common Vitest habits; practice 4 is a
    // DevDigest rule the model only knows from the skill.
    name: "isReviewStale tests pin the clock and comment every expect",
    kind: "quality",
    prompt: STALE_REVIEW_PROMPT,
    grounding: ["isReviewStale", "expect("],
    practices: [
      "calls vi.useFakeTimers() and pins a fixed date with vi.setSystemTime(...)",
      "restores real timers with vi.useRealTimers() inside afterEach",
      "does not mock isReviewStale itself (no vi.mock of its module, no vi.spyOn or vi.fn replacing it)",
      "the line directly above every expect(...) is a // comment stating the expected behaviour, one comment per expect",
    ],
    // Every practice is part of the skill's contract (100% with the skill in the benchmark), so the
    // CI gate requires all of them: at 0.75 a skill with the comment rule removed still passed 3/4.
    threshold: 1.0,
  },
  {
    name: "summarizeFindings tests use a fake LLM provider and assert on structure",
    kind: "quality",
    prompt: SUMMARIZE_FINDINGS_PROMPT,
    grounding: ["summarizeFindings", "expect("],
    practices: [
      "replaces the LLM with a fake LLMProvider (an object or class) passed to summarizeFindings; no real SDK or network call",
      "uses neither toMatchSnapshot nor toMatchInlineSnapshot",
      "checks generatedAt deterministically: either pins the clock with vi.setSystemTime and asserts the exact ISO string, or matches it with expect.any(String) / expect.stringMatching",
      "asserts the structured fields highCount and files of the result",
      "has a test that an empty findings list returns without calling the LLM",
      "has an afterEach that restores mocks or timers (vi.restoreAllMocks, vi.useRealTimers or equivalent)",
      "the line directly above every expect(...) is a // comment stating the expected behaviour, one comment per expect",
    ],
    threshold: 0.75,
  },
];
