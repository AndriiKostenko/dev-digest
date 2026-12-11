import { sql } from 'drizzle-orm';
import { pgTable, uuid, text, integer, primaryKey, index, check } from 'drizzle-orm/pg-core';
import { agents } from './agents';
import { skills } from './skills';

// ============================================================ Project context
//
// Ordered repo-relative document paths attached to an agent or a skill. Paths
// only: the text is read from the repo clone at run time. No column lives on
// `agents`/`skills`, so version snapshots never include attachments.

export const agentContextDocs = pgTable(
  'agent_context_docs',
  {
    agentId: uuid('agent_id')
      .notNull()
      .references(() => agents.id, { onDelete: 'cascade' }),
    path: text('path').notNull(),
    position: integer('position').notNull(),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.agentId, t.path] }),
    pathIdx: index('agent_context_docs_path_idx').on(t.path),
    positionCheck: check('agent_context_docs_position_check', sql`${t.position} >= 0`),
  }),
);

export const skillContextDocs = pgTable(
  'skill_context_docs',
  {
    skillId: uuid('skill_id')
      .notNull()
      .references(() => skills.id, { onDelete: 'cascade' }),
    path: text('path').notNull(),
    position: integer('position').notNull(),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.skillId, t.path] }),
    pathIdx: index('skill_context_docs_path_idx').on(t.path),
    positionCheck: check('skill_context_docs_position_check', sql`${t.position} >= 0`),
  }),
);
