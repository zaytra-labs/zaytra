import { DBOS } from "@dbos-inc/dbos-sdk";
import { getCache, setCacheWorkflowGuard } from "@zaytra/cache";
import { sql } from "drizzle-orm";
import { AsyncLocalStorage } from "node:async_hooks";

setCacheWorkflowGuard(() => DBOS.workflowID !== undefined);

/** Tag change journal in the business database (ADR-022). */
export const CACHE_TAG_CHANGES_TABLE = "cache.tag_changes";

/** Journal row of a change: new tag versions and the lease generation before the bump statement. */
export interface TagChangeRow {
  readonly id: string;
  readonly tags: readonly string[];
  readonly versions: readonly string[];
  readonly generation: number;
}

export interface TagChangeInput {
  /** Sorted unique tags of the transaction. */
  readonly tags: readonly string[];
}

/**
 * Bump of tag versions and a journal row in the change transaction, as the last statement before
 * commit. Returns the new versions in tag order.
 */
export type TagChangeWriter = (
  tx: unknown,
  input: TagChangeInput,
) => Promise<{ id: string; tags: string[]; versions: string[] }>;

interface DrizzleExecutor {
  execute(query: unknown): Promise<unknown>;
  select: unknown;
}

export function isDrizzleExecutor(tx: unknown): tx is DrizzleExecutor {
  return (
    !!tx &&
    typeof tx === "object" &&
    typeof (tx as DrizzleExecutor).execute === "function" &&
    typeof (tx as DrizzleExecutor).select === "function"
  );
}

function rowsOf<R>(result: unknown): R[] {
  if (Array.isArray(result)) {
    return result as R[];
  }
  return ((result as { rows?: R[] } | null)?.rows ?? []) as R[];
}

const textArray = (values: readonly string[]) =>
  sql`ARRAY(SELECT jsonb_array_elements_text(${JSON.stringify(values)}::jsonb))::text[]`;

/**
 * Bump via the transaction's Drizzle `execute` (both `TransactionManager` paths). Tags are unique
 * and sorted, so bumps of different transactions take tag row locks in the same order. `DO UPDATE
 * SET` is evaluated after the row lock is acquired: tag versions follow commit order. There is no
 * `NOTIFY` here: the signal is sent after commit by a separate transaction.
 */
export const drizzleTagChangeWriter: TagChangeWriter = async (tx, input) => {
  if (!isDrizzleExecutor(tx)) {
    throw new Error("CACHE_TAG_CHANGES_UNSUPPORTED_TRANSACTION");
  }
  const [row] = rowsOf<{ id: string | number; tags: string[]; versions: string[] }>(
    await tx.execute(
      sql`WITH bumped AS (
            INSERT INTO cache.tag_versions (tag, version)
            SELECT t, nextval('cache.tag_version_seq') FROM unnest(${textArray(input.tags)}) AS t
            ON CONFLICT (tag) DO UPDATE SET version = nextval('cache.tag_version_seq')
            RETURNING tag, version
          ), change AS (
            INSERT INTO cache.tag_changes (tags, versions)
            SELECT array_agg(tag ORDER BY tag), array_agg(version ORDER BY tag) FROM bumped
            RETURNING id, tags, versions
          )
          SELECT id::text AS id, tags, versions::text[] AS versions FROM change`,
    ),
  );
  if (!row) {
    throw new Error("CACHE_TAG_CHANGES_INSERT_FAILED");
  }
  return { id: String(row.id), tags: row.tags, versions: row.versions };
};

/**
 * Whether the transaction is writing: `txid_current_if_assigned()` is non-null only after a write.
 * Needed for the `cache_write_without_tags_total` counter; a transaction of another kind is not
 * checked.
 */
export async function transactionWrote(tx: unknown): Promise<boolean | undefined> {
  if (!isDrizzleExecutor(tx)) {
    return undefined;
  }
  const [row] = rowsOf<{ wrote: boolean }>(
    await tx.execute(sql`SELECT txid_current_if_assigned() IS NOT NULL AS wrote`),
  );
  return row?.wrote === true;
}

const committed = new AsyncLocalStorage<TagChangeRow[]>();

/**
 * Journal rows after commit: versions of an own change go to the process lease (`applyOwn`) plus a
 * signal to other processes. There is no delivery to Redis and no reconciliation: the journal is
 * the source of truth.
 */
export class TagChanges {
  /**
   * Collects rows inserted by DBOS transactions inside fn (`runWithExistingTransaction`).
   * The caller applies them after commit.
   */
  static async capture<T>(fn: () => Promise<T>): Promise<{ value: T; rows: TagChangeRow[] }> {
    const rows: TagChangeRow[] = [];
    const value = await committed.run(rows, fn);
    return { value, rows };
  }

  /** A row of a transaction owned by the caller (`capture`); without it the journal picks it up. */
  static record(row: TagChangeRow): void {
    committed.getStore()?.push(row);
  }

  /**
   * After commit: an own change is visible immediately, other processes learn about it via
   * `NOTIFY`.
   */
  static committed(rows: readonly TagChangeRow[]): void {
    if (!rows.length) {
      return;
    }
    const cache = getCache();
    for (const row of rows) {
      cache.applyOwn(
        row.tags.map((tag, i) => [tag, row.versions[i]!] as const),
        row.generation,
      );
    }
    cache.signal();
  }
}
