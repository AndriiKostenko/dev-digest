import { and, eq, inArray, sql } from 'drizzle-orm';
import { OnboardingTour } from '@devdigest/shared';
import type { DbOrTx } from '../../db/client.js';
import * as t from '../../db/schema.js';
import { CLONE_JOB_KIND } from './constants.js';
import type { OnboardingRepo, OnboardingRepository } from './ports.js';

/** Postgres foreign_key_violation: the repo was deleted while a tour was generated. */
const FK_VIOLATION = '23503';

function pgCode(err: unknown): string | undefined {
  const e = err as { code?: unknown; cause?: { code?: unknown } } | null;
  const code = e?.code ?? e?.cause?.code;
  return typeof code === 'string' ? code : undefined;
}

/**
 * Infrastructure ring: the only code that knows the `onboarding` table (one row
 * per repo, the tour in `json`). The table has no workspace column, so the
 * service checks the repo with `findRepo` (workspace-scoped) first.
 */
export class DrizzleOnboardingRepository implements OnboardingRepository {
  constructor(private readonly db: DbOrTx) {}

  async findRepo(workspaceId: string, repoId: string): Promise<OnboardingRepo | null> {
    const [row] = await this.db
      .select({ id: t.repos.id, fullName: t.repos.fullName, clonePath: t.repos.clonePath })
      .from(t.repos)
      .where(and(eq(t.repos.workspaceId, workspaceId), eq(t.repos.id, repoId)));
    return row ?? null;
  }

  async cloneJobActive(workspaceId: string, repoId: string): Promise<boolean> {
    const [row] = await this.db
      .select({ id: t.jobs.id })
      .from(t.jobs)
      .where(
        and(
          eq(t.jobs.workspaceId, workspaceId),
          eq(t.jobs.kind, CLONE_JOB_KIND),
          inArray(t.jobs.status, ['queued', 'running']),
          sql`${t.jobs.payload}->>'repoId' = ${repoId}`,
        ),
      )
      .limit(1);
    return row !== undefined;
  }

  async getTour(repoId: string): Promise<OnboardingTour | null> {
    const [row] = await this.db
      .select({ json: t.onboarding.json })
      .from(t.onboarding)
      .where(eq(t.onboarding.repoId, repoId));
    if (!row) return null;
    // A row in the old format (sections incl. routes_and_apis) is "no stored tour" (D3).
    const parsed = OnboardingTour.safeParse(row.json);
    return parsed.success ? parsed.data : null;
  }

  async saveTour(repoId: string, tour: OnboardingTour): Promise<boolean> {
    const generatedAt = tour.generated_at ? new Date(tour.generated_at) : new Date();
    try {
      await this.db
        .insert(t.onboarding)
        .values({ repoId, json: tour, generatedAt })
        .onConflictDoUpdate({ target: t.onboarding.repoId, set: { json: tour, generatedAt } });
      return true;
    } catch (err) {
      if (pgCode(err) === FK_VIOLATION) return false;
      throw err;
    }
  }
}
