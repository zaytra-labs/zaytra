import { sql } from "drizzle-orm";
import type { Database } from "../../infrastructure/db/database.js";
import { table } from "../../repositories/lifecycle/states.js";
import type { Target } from "../../services/lifecycle/contracts.js";

// Storage/realm tests start from a claim already made by the scheduler.
// End-to-end transition tests use the real request and claim instead.
export async function claimed(db: Database, target: Target) {
  await db.execute(sql`WITH instant AS (SELECT clock_timestamp() AS at)
    UPDATE ${table(target)} SET lifecycle_state='PURGING',lifecycle_generation=1,
      request_id=gen_random_uuid(),cutoff_at=instant.at - interval '720 hours',
      purge_deadline_at=instant.at FROM instant WHERE id=${target.projectId ?? target.organizationId}`);
}

export async function expire(db: Database, target: Target) {
  await db.execute(sql`WITH instant AS (SELECT clock_timestamp() AS at)
    UPDATE ${table(target)} SET cutoff_at=instant.at - interval '720 hours',purge_deadline_at=instant.at
    FROM instant WHERE id=${target.projectId ?? target.organizationId} AND lifecycle_state='PENDING_DELETION'`);
}
