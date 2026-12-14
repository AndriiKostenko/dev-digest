import { and, asc, eq, exists, sql } from 'drizzle-orm';
import type { DbOrTx } from '../../db/client.js';
import * as t from '../../db/schema.js';
import type { ProjectContextRepository, RunAttachedPaths } from './ports.js';

/** Infrastructure ring: Drizzle queries for document attachments. Workspace scope comes from joins. */
export class DrizzleProjectContextRepository implements ProjectContextRepository {
  constructor(private readonly db: DbOrTx) {}

  async findRepoClone(workspaceId: string, repoId: string) {
    const [row] = await this.db
      .select({ clonePath: t.repos.clonePath })
      .from(t.repos)
      .where(and(eq(t.repos.workspaceId, workspaceId), eq(t.repos.id, repoId)));
    return row ?? null;
  }

  async agentExists(workspaceId: string, agentId: string): Promise<boolean> {
    return agentInWorkspace(this.db, workspaceId, agentId);
  }

  async skillExists(workspaceId: string, skillId: string): Promise<boolean> {
    return skillInWorkspace(this.db, workspaceId, skillId);
  }

  async getAgentPaths(workspaceId: string, agentId: string): Promise<string[]> {
    const rows = await this.db
      .select({ path: t.agentContextDocs.path })
      .from(t.agentContextDocs)
      .innerJoin(t.agents, eq(t.agentContextDocs.agentId, t.agents.id))
      .where(and(eq(t.agents.workspaceId, workspaceId), eq(t.agentContextDocs.agentId, agentId)))
      .orderBy(asc(t.agentContextDocs.position));
    return rows.map((r) => r.path);
  }

  async getSkillPaths(workspaceId: string, skillId: string): Promise<string[]> {
    const rows = await this.db
      .select({ path: t.skillContextDocs.path })
      .from(t.skillContextDocs)
      .innerJoin(t.skills, eq(t.skillContextDocs.skillId, t.skills.id))
      .where(and(eq(t.skills.workspaceId, workspaceId), eq(t.skillContextDocs.skillId, skillId)))
      .orderBy(asc(t.skillContextDocs.position));
    return rows.map((r) => r.path);
  }

  async setAgentPaths(workspaceId: string, agentId: string, paths: string[]): Promise<boolean> {
    return this.db.transaction(async (tx) => {
      if (!(await agentInWorkspace(tx, workspaceId, agentId, true))) return false;
      await tx.delete(t.agentContextDocs).where(eq(t.agentContextDocs.agentId, agentId));
      if (paths.length > 0) {
        await tx
          .insert(t.agentContextDocs)
          .values(paths.map((path, position) => ({ agentId, path, position })));
      }
      return true;
    });
  }

  async setSkillPaths(workspaceId: string, skillId: string, paths: string[]): Promise<boolean> {
    return this.db.transaction(async (tx) => {
      if (!(await skillInWorkspace(tx, workspaceId, skillId, true))) return false;
      await tx.delete(t.skillContextDocs).where(eq(t.skillContextDocs.skillId, skillId));
      if (paths.length > 0) {
        await tx
          .insert(t.skillContextDocs)
          .values(paths.map((path, position) => ({ skillId, path, position })));
      }
      return true;
    });
  }

  async runPaths(workspaceId: string, agentId: string): Promise<RunAttachedPaths> {
    const agentPaths = await this.getAgentPaths(workspaceId, agentId);
    const rows = await this.db
      .select({
        skillId: t.agentSkills.skillId,
        enabled: t.skills.enabled,
        path: t.skillContextDocs.path,
      })
      .from(t.agentSkills)
      .innerJoin(t.agents, eq(t.agentSkills.agentId, t.agents.id))
      .innerJoin(t.skills, eq(t.agentSkills.skillId, t.skills.id))
      .leftJoin(t.skillContextDocs, eq(t.skillContextDocs.skillId, t.skills.id))
      .where(and(eq(t.agents.workspaceId, workspaceId), eq(t.agentSkills.agentId, agentId)))
      .orderBy(asc(t.agentSkills.order), asc(t.agentSkills.skillId), asc(t.skillContextDocs.position));
    const skills: RunAttachedPaths['skills'] = [];
    let current: { id: string; enabled: boolean; paths: string[] } | null = null;
    for (const r of rows) {
      if (!current || current.id !== r.skillId) {
        current = { id: r.skillId, enabled: r.enabled, paths: [] };
        skills.push(current);
      }
      if (r.path !== null) current.paths.push(r.path);
    }
    return { agentPaths, skills: skills.map(({ enabled, paths }) => ({ enabled, paths })) };
  }

  async briefPaths(workspaceId: string): Promise<RunAttachedPaths[]> {
    const agents = await this.db
      .select({ id: t.agents.id })
      .from(t.agents)
      .where(and(eq(t.agents.workspaceId, workspaceId), eq(t.agents.enabled, true)))
      .orderBy(asc(t.agents.createdAt), asc(t.agents.id));
    const out: RunAttachedPaths[] = [];
    for (const a of agents) out.push(await this.runPaths(workspaceId, a.id));
    return out;
  }

  async countAgentsUsing(workspaceId: string, path: string): Promise<number> {
    const direct = this.db
      .select({ one: sql`1` })
      .from(t.agentContextDocs)
      .where(and(eq(t.agentContextDocs.agentId, t.agents.id), eq(t.agentContextDocs.path, path)));
    const viaSkill = this.db
      .select({ one: sql`1` })
      .from(t.agentSkills)
      .innerJoin(t.skills, eq(t.agentSkills.skillId, t.skills.id))
      .innerJoin(t.skillContextDocs, eq(t.skillContextDocs.skillId, t.skills.id))
      .where(
        and(
          eq(t.agentSkills.agentId, t.agents.id),
          eq(t.skills.enabled, true),
          eq(t.skillContextDocs.path, path),
        ),
      );
    const [row] = await this.db
      .select({ n: sql<number>`count(*)::int` })
      .from(t.agents)
      .where(and(eq(t.agents.workspaceId, workspaceId), sql`(${exists(direct)} or ${exists(viaSkill)})`));
    return row?.n ?? 0;
  }
}

/**
 * Whether the agent is in the workspace. With `lock`, the agent row is locked
 * for the transaction, so two concurrent saves of one agent run one after the
 * other instead of colliding on the attachment primary key.
 */
async function agentInWorkspace(
  db: DbOrTx,
  workspaceId: string,
  agentId: string,
  lock = false,
): Promise<boolean> {
  const q = db
    .select({ id: t.agents.id })
    .from(t.agents)
    .where(and(eq(t.agents.workspaceId, workspaceId), eq(t.agents.id, agentId)));
  const [row] = lock ? await q.for('update') : await q;
  return row !== undefined;
}

async function skillInWorkspace(
  db: DbOrTx,
  workspaceId: string,
  skillId: string,
  lock = false,
): Promise<boolean> {
  const q = db
    .select({ id: t.skills.id })
    .from(t.skills)
    .where(and(eq(t.skills.workspaceId, workspaceId), eq(t.skills.id, skillId)));
  const [row] = lock ? await q.for('update') : await q;
  return row !== undefined;
}
