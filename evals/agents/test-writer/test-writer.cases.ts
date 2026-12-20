import type { AgentCase } from "../../src/index.js";
import { fixtureReader } from "../../src/index.js";

const fx = fixtureReader(import.meta.url);

// The same isReviewStale fixture as the unit-testing skill case, so the agent and the skill are
// measured on one task. The agent runs read-only here (the engine strips Write/Edit/Bash), so the
// test file must come back in the reply.
const STALE_REVIEW_PROMPT = `Write unit tests for isReviewStale (stale-review.ts).
Return the whole stale-review.test.ts file in your reply; do not create or edit any files.

\`\`\`ts
${fx("stale-review.ts")}
\`\`\``;

export const cases: AgentCase[] = [
  {
    name: "isReviewStale tests pin the clock and open with a Covers block",
    kind: "quality",
    prompt: STALE_REVIEW_PROMPT,
    practices: [
      "calls vi.useFakeTimers() and pins a fixed date with vi.setSystemTime(...)",
      "restores real timers with vi.useRealTimers() inside afterEach",
      "does not mock isReviewStale itself (no vi.mock of its module, no vi.spyOn or vi.fn replacing it)",
      "the test file starts with a `// Covers:` comment block listing the behaviours the file checks",
    ],
    threshold: 0.75,
    maxTurns: 12,
  },
];
