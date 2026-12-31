import type { Pool, PoolClient } from "pg";
import { defaultCacheVersionOptions, type CacheVersionOptions } from "../types.js";

/**
 * Call once at the end of the business transaction. Lock tags in a stable order.
 * Allocate a fresh sequence number AFTER locking a conflicting row: a competing
 * insert may have allocated its proposed version before waiting for our lock.
 * Updates consume both the proposed and final numbers. Gaps are intentional.
 */
export async function bumpTags(
  tx: PoolClient,
  tags: readonly string[],
): Promise<[string, string][]> {
  if (!tags.length) {
    return [];
  }
  const { rows } = await tx.query<{ tag: string; version: string }>(
    `
    WITH bumped AS (
      INSERT INTO cache.tag_versions(tag,version)
      SELECT tag, nextval('cache.tag_version_seq')
      FROM (SELECT DISTINCT unnest($1::text[]) AS tag) AS input ORDER BY tag
      ON CONFLICT (tag) DO UPDATE SET version = nextval('cache.tag_version_seq')
      RETURNING tag,version
    ), journal AS (
      INSERT INTO cache.tag_changes(tags,versions)
      SELECT array_agg(tag ORDER BY tag), array_agg(version ORDER BY tag) FROM bumped
    )
    SELECT tag,version::text FROM bumped ORDER BY tag`,
    [tags],
  );
  return rows.map(({ tag, version }) => [tag, version]);
}

/** One bounded maintenance pass. Concurrent workers skip each other's rows. */
export async function pruneJournal(
  db: Pool | PoolClient,
  options: Pick<
    CacheVersionOptions,
    "retention_seconds" | "reset_after_ms" | "alive_max_age_ms"
  > = defaultCacheVersionOptions,
  limit = 1000,
): Promise<number> {
  const age = options.retention_seconds;
  if (
    !Number.isSafeInteger(age) ||
    age <= 0 ||
    !(age * 1000 > Math.max(options.reset_after_ms, options.alive_max_age_ms * 1.1))
  ) {
    throw new RangeError("CACHE_UNSAFE_RETENTION");
  }
  if (!Number.isSafeInteger(limit) || limit < 1) {
    throw new RangeError("CACHE_INVALID_LIMIT");
  }
  const result = await db.query(
    `
    DELETE FROM cache.tag_changes WHERE id IN (
      SELECT id FROM cache.tag_changes
      WHERE created_at < statement_timestamp() - $1 * interval '1 second'
      ORDER BY created_at, id LIMIT $2 FOR UPDATE SKIP LOCKED
    )`,
    [age, limit],
  );
  return result.rowCount ?? 0;
}
