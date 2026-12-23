import { test } from "./api.js";
import { connectDatabase, query } from "./database.js";
import { expect } from "./testing.js";

export async function reachDeadline(
  database: string,
  type: "project" | "organization",
  id: string,
) {
  test.setTimeout(120_000);
  const rows = await query(
    database,
    `WITH deadline AS (SELECT clock_timestamp() AS instant)
    UPDATE iam.${type} SET cutoff_at=instant-interval '720 hours',purge_deadline_at=instant
    FROM deadline WHERE id=$1 AND lifecycle_state='PENDING_DELETION' RETURNING id`,
    [id],
  );
  expect(rows).toHaveLength(1);
  await expect
    .poll(
      async () =>
        (await query(database, `SELECT lifecycle_state FROM iam.${type} WHERE id=$1`, [id]))[0]
          ?.lifecycle_state,
      { timeout: 90000, intervals: [1000, 2000] },
    )
    .toEqual("PURGED");
}

export async function projectState(database: string, name: string) {
  const rows = await query(
    database,
    `
 SELECT p.id, p.organization_id, p.updated_at, p.deleted_at, p.display_name, p.provisioning,
   ARRAY(SELECT r.name FROM iam.role r WHERE r.organization_id=p.organization_id
     AND r.domain='project:'||p.id AND r.is_system ORDER BY r.name) AS roles,
   ARRAY(SELECT r.name FROM iam.user_role u JOIN iam.role r ON u.role_id=r.id
     JOIN iam.organization_member m ON m.user_id=u.user_id AND m.organization_id=u.organization_id
     WHERE u.organization_id=p.organization_id AND u.domain='project:'||p.id AND m.is_owner) AS grants,
   (SELECT count(*)::int FROM media.asset_groups WHERE owner_type='project' AND owner_id=p.id::text) AS groups
 FROM iam.project p WHERE p.name=$1 ORDER BY p.created_at DESC`,
    [name],
  );
  return rows[0];
}

export async function withBlockedMediaInsert<T>(
  business: string,
  create: () => Promise<T>,
  whilePending: () => Promise<void>,
): Promise<T> {
  const blocker = await connectDatabase(business);
  let creating: Promise<T>;
  try {
    await blocker.query("BEGIN");
    await blocker.query("LOCK TABLE media.asset_groups IN SHARE MODE");
    creating = create();
    await expect
      .poll(
        () =>
          query(
            business,
            `SELECT 1 FROM pg_locks WHERE relation='media.asset_groups'::regclass
        AND mode='RowExclusiveLock' AND NOT granted`,
          ),
        { timeout: 10000 },
      )
      .toHaveLength(1);
    await whilePending();
  } finally {
    await blocker.end();
  }
  return creating;
}
