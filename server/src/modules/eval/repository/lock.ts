import { sql } from 'drizzle-orm';
import type { DbOrTx } from '../../../db/client.js';

/**
 * Transaction-scoped advisory lock on one agent's eval dataset. Run starts and
 * case writes (create, update, delete) take it first, so a run's case snapshot
 * and its `dataset_version` / `dataset_hash` always come from the same dataset
 * (AC-18): a case write cannot commit between the snapshot's two reads.
 * Call it inside a transaction; the lock is released on commit or rollback.
 */
export async function lockAgentDataset(tx: DbOrTx, agentId: string): Promise<void> {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended('eval:' || ${agentId}::text, 0))`);
}
