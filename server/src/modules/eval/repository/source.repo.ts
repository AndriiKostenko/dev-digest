import { and, eq } from 'drizzle-orm';
import { FindingCategory, Severity } from '@devdigest/shared';
import type { DbOrTx } from '../../../db/client.js';
import * as t from '../../../db/schema.js';
import type { EvalFindingSource } from '../ports.js';

/**
 * Read-only source of a case draft: `findings ⋈ reviews ⋈ pull_requests`, the
 * finding file's `pr_files` patch and the case already built from the finding.
 * Workspace scope comes from `reviews.workspace_id`. The reviews module exposes
 * no such read, so the tables are queried here (plan: Risks, [SPEC]).
 */
export async function findDraftSource(
  db: DbOrTx,
  workspaceId: string,
  findingId: string,
): Promise<EvalFindingSource | null> {
  const [row] = await db
    .select({
      id: t.findings.id,
      file: t.findings.file,
      startLine: t.findings.startLine,
      endLine: t.findings.endLine,
      severity: t.findings.severity,
      category: t.findings.category,
      title: t.findings.title,
      acceptedAt: t.findings.acceptedAt,
      dismissedAt: t.findings.dismissedAt,
      prId: t.pullRequests.id,
      prTitle: t.pullRequests.title,
      prBody: t.pullRequests.body,
      agentId: t.agents.id,
      agentName: t.agents.name,
    })
    .from(t.findings)
    .innerJoin(t.reviews, eq(t.reviews.id, t.findings.reviewId))
    .innerJoin(t.pullRequests, eq(t.pullRequests.id, t.reviews.prId))
    // reviews.agent_id has no FK: a deleted agent (or another workspace's id) joins as null.
    .leftJoin(t.agents, and(eq(t.agents.id, t.reviews.agentId), eq(t.agents.workspaceId, workspaceId)))
    .where(and(eq(t.findings.id, findingId), eq(t.reviews.workspaceId, workspaceId)));
  if (!row) return null;

  const [file] = await db
    .select({ patch: t.prFiles.patch })
    .from(t.prFiles)
    .where(and(eq(t.prFiles.prId, row.prId), eq(t.prFiles.path, row.file)))
    .limit(1);

  const [existing] = await db
    .select({ id: t.evalCases.id })
    .from(t.evalCases)
    .where(and(eq(t.evalCases.workspaceId, workspaceId), eq(t.evalCases.sourceFindingId, findingId)))
    .limit(1);

  const severity = Severity.safeParse(row.severity);
  const category = FindingCategory.safeParse(row.category);
  return {
    finding: {
      id: row.id,
      file: row.file,
      start_line: row.startLine,
      end_line: row.endLine,
      severity: severity.success ? severity.data : null,
      category: category.success ? category.data : null,
      title: row.title,
      accepted: row.acceptedAt !== null,
      dismissed: row.dismissedAt !== null,
    },
    agent: row.agentId && row.agentName !== null ? { id: row.agentId, name: row.agentName } : null,
    prTitle: row.prTitle,
    prBody: row.prBody,
    filePatch: file?.patch ? file.patch : null,
    existingCaseId: existing?.id ?? null,
  };
}
