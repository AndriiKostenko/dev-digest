import { and, eq } from 'drizzle-orm';
import { PrBrief } from '@devdigest/shared';
import type { DbOrTx } from '../../db/client.js';
import * as t from '../../db/schema.js';
import type { BriefChangedFile } from './domain.js';
import type { BriefPull, BriefRepository } from './ports.js';

/** Postgres foreign_key_violation: the PR was deleted while its brief was generated. */
const FK_VIOLATION = '23503';

function pgCode(err: unknown): string | undefined {
  const e = err as { code?: unknown; cause?: { code?: unknown } } | null;
  const code = e?.code ?? e?.cause?.code;
  return typeof code === 'string' ? code : undefined;
}

/**
 * Infrastructure ring: the only code that knows the `pr_brief` table (one row per
 * PR, the brief in `json`). `pr_brief` and `pr_files` have no workspace column, so
 * the service checks the PR with `findPull` (workspace-scoped) first.
 */
export class DrizzleBriefRepository implements BriefRepository {
  constructor(private readonly db: DbOrTx) {}

  async findPull(workspaceId: string, prId: string): Promise<BriefPull | null> {
    const [row] = await this.db
      .select({
        id: t.pullRequests.id,
        repoId: t.pullRequests.repoId,
        title: t.pullRequests.title,
        body: t.pullRequests.body,
        headSha: t.pullRequests.headSha,
        clonePath: t.repos.clonePath,
      })
      .from(t.pullRequests)
      .innerJoin(t.repos, eq(t.repos.id, t.pullRequests.repoId))
      .where(and(eq(t.pullRequests.workspaceId, workspaceId), eq(t.pullRequests.id, prId)));
    return row ?? null;
  }

  async listFiles(prId: string): Promise<BriefChangedFile[]> {
    return this.db
      .select({
        path: t.prFiles.path,
        additions: t.prFiles.additions,
        deletions: t.prFiles.deletions,
        patch: t.prFiles.patch,
      })
      .from(t.prFiles)
      .where(eq(t.prFiles.prId, prId))
      .orderBy(t.prFiles.path);
  }

  async getBrief(prId: string): Promise<PrBrief | null> {
    const [row] = await this.db.select({ json: t.prBrief.json }).from(t.prBrief).where(eq(t.prBrief.prId, prId));
    if (!row) return null;
    // A row in an older format is "no brief" (AC-29): the client offers Generate.
    const parsed = PrBrief.safeParse(row.json);
    return parsed.success ? parsed.data : null;
  }

  async saveBrief(prId: string, brief: PrBrief): Promise<boolean> {
    try {
      await this.db
        .insert(t.prBrief)
        .values({ prId, json: brief })
        .onConflictDoUpdate({ target: t.prBrief.prId, set: { json: brief } });
      return true;
    } catch (err) {
      if (pgCode(err) === FK_VIOLATION) return false;
      throw err;
    }
  }
}
