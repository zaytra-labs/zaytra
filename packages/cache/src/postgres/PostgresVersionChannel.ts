import type { Pool } from "pg";
import { safeMetric, type CacheMetricSink } from "../metrics.js";
import type { VersionChannelState } from "../lease/VersionLease.js";
import type { CacheVersionOptions } from "../types.js";
import {
  listenToPostgresChannel,
  type PostgresChannelListener,
  type PostgresListenerSession,
} from "./listen.js";
import { CACHE_TAG_CHANGES_CHANNEL } from "./PostgresVersionStore.js";

/** Journal receiver: the process cache. */
export interface VersionJournalTarget {
  applyJournal(versions: readonly (readonly [string, string])[]): void;
  /** Lease cleanup: return after idleness or channel start. */
  resetLease(): void;
  /**
   * Database epoch from the journal read; a different epoch clears L1 and the lease and returns
   * `true`.
   */
  setEpoch(epoch: string): boolean;
  checkDrift(): void;
  setChannelState(state: () => VersionChannelState): void;
}

type ReadTrigger = "listening" | "notify" | "tick";

interface JournalRow {
  xip: string[];
  epoch: string;
  id: string | null;
  xid: string | null;
  tags: string[] | null;
  versions: string[] | null;
  age: number | null;
}

/**
 * Starting position: the largest `id` of visible rows and the in-progress transactions of the same
 * snapshot (`pg_snapshot_xip`; all of them are not younger than the `xmin` horizon).
 */
const START_SQL = `WITH snap AS (SELECT pg_current_snapshot() AS s)
SELECT ARRAY(SELECT x::text FROM pg_snapshot_xip(snap.s) AS x) AS xip,
       (SELECT value::text FROM cache.epoch) AS epoch,
       (SELECT COALESCE(max(id), 0)::text FROM cache.tag_changes) AS last_id
  FROM snap`;

/**
 * Each journal row is read once. A row's `id` is assigned at bump time, before commit, so a row
 * with a smaller `id` may become visible later than a row with a larger one. Such a row belongs to
 * a transaction that was in progress in the previous read's snapshot: bump first writes
 * `cache.tag_versions`, and the transaction has its `xid` earlier than the row has its `id`.
 * Therefore a read takes rows with `id` greater than the one already read, plus rows of
 * transactions from the previous snapshot's in-progress list; after the read the list is the
 * in-progress transactions of the current snapshot (the `xmin` horizon moves together with it).
 *
 * The row set is `id > $1 OR xid = ANY($2)`, written as two disjoint branches of `UNION ALL`: an
 * `OR` in a single condition prevents the plan from using a primary-key range. The first branch is
 * the `id > $1` range on the primary key, stopping at the limit. The second is rows of transactions
 * from the list with `id <= $1` (index `tag_changes_xid`); rows with `id > $1` are already in the
 * first branch, so a row never arrives twice. The first `$3` by `id` of the union equal the first
 * `$3` by `id` of the whole set, because each branch returns its own first `$3`. An empty list
 * disables the second branch with a condition independent of table rows (`cardinality`): the plan
 * does not touch the index. Both branches and the snapshot `h` are read by a single statement, that
 * is, with a single snapshot.
 */
const JOURNAL_SQL = `WITH snap AS (SELECT pg_current_snapshot() AS s),
h AS (SELECT ARRAY(SELECT x::text FROM pg_snapshot_xip(snap.s) AS x) AS xip,
             (SELECT value::text FROM cache.epoch) AS epoch
        FROM snap),
c AS ((SELECT id, xid, tags, versions, created_at
         FROM cache.tag_changes
        WHERE id > $1::bigint
        ORDER BY id
        LIMIT $3)
      UNION ALL
      (SELECT id, xid, tags, versions, created_at
         FROM cache.tag_changes
        WHERE cardinality($2::xid8[]) > 0 AND xid = ANY($2::xid8[]) AND id <= $1::bigint
        ORDER BY id
        LIMIT $3))
SELECT h.xip, h.epoch, c.id::text AS id, c.xid::text AS xid, c.tags, c.versions::text[] AS versions,
       EXTRACT(EPOCH FROM clock_timestamp() - c.created_at)::float8 AS age
  FROM h LEFT JOIN c ON true
 ORDER BY c.id
 LIMIT $3`;

const RESTART_MS = 5000;

/** Value of `cache_versions_channel_state`: 0 = `alive`, 1 = `degraded`, 2 = `dead`. */
export const CHANNEL_STATE_CODE: Record<VersionChannelState, number> = {
  alive: 0,
  degraded: 1,
  dead: 2,
};

/**
 * The process version channel: one session connection with `LISTEN cache_tag_changes` on a direct
 * endpoint. The journal is read through the same connection after each `LISTEN` (catches up on what
 * was missed), on notification and on tick. A timeout or read error closes the connection, so a
 * silent disconnect is detected no later than a tick plus timeout.
 */
export class PostgresVersionChannel {
  /** The largest `id` read; `undefined` means no position is selected (start, idleness). */
  private lastId?: bigint;
  /**
   * In-progress transactions of the previous read's snapshot: their rows may still become visible.
   */
  private pending: string[] = [];
  /**
   * Rows read from `pending` transactions: while `pending` holds past transactions (window
   * larger than the limit), their rows match the read again and are not applied twice. One row per
   * transaction, so the set is no larger than the in-progress list.
   */
  private seen = new Set<string>();
  private session?: PostgresListenerSession;
  /**
   * The current session has finished reading the journal after `LISTEN`. Until then the channel is
   * `dead`: changes made during the disconnect have not been applied yet, and a version read from
   * the database during the disconnect does not live by the `alive` rule.
   */
  private synced = false;
  private listener?: PostgresChannelListener;
  private lastReadOk = Number.NEGATIVE_INFINITY;
  private degraded = false;
  private reading = false;
  private again = false;
  private listened = false;
  private closed = false;
  private ticker?: ReturnType<typeof setInterval>;
  private restartTimer?: ReturnType<typeof setTimeout>;

  constructor(
    private readonly pool: Pool,
    private readonly target: VersionJournalTarget,
    private readonly options: CacheVersionOptions,
    private readonly metric: CacheMetricSink = safeMetric(),
  ) {}

  state(): VersionChannelState {
    if (
      !this.session ||
      !this.synced ||
      performance.now() - this.lastReadOk > this.options.alive_ms
    ) {
      return "dead";
    }
    return this.degraded ? "degraded" : "alive";
  }

  start(): void {
    this.target.setChannelState(() => this.state());
    this.ticker ??= setInterval(() => {
      this.metric("cache_versions_channel_state", CHANNEL_STATE_CODE[this.state()]);
      void this.read("tick");
    }, this.options.tick_ms);
    this.ticker.unref?.();
    void this.listen();
  }

  private async listen() {
    if (this.closed) {
      return;
    }
    try {
      this.listener = await listenToPostgresChannel(
        this.pool,
        CACHE_TAG_CHANGES_CHANNEL,
        () => void this.read("notify"),
        () => {
          this.session = undefined;
        },
        {
          onListening: (session) => {
            if (this.listened) {
              this.metric("cache_versions_reconnects_total", 1);
            }
            this.listened = true;
            this.session = session;
            this.synced = false;
            void this.read("listening");
          },
        },
      );
      if (this.closed) {
        await this.listener.unlisten();
      }
    } catch {
      // The first connection failed: the subscription does not retry it by itself.
      this.restartTimer = setTimeout(() => void this.listen(), RESTART_MS);
      this.restartTimer.unref?.();
    }
  }

  private async read(trigger: ReadTrigger) {
    const session = this.session;
    if (!session || this.closed) {
      return;
    }
    if (this.reading) {
      this.again = true;
      return;
    }
    this.reading = true;
    try {
      let current: ReadTrigger = trigger;
      do {
        this.again = false;
        this.metric("cache_versions_journal_reads_total", 1, { trigger: current });
        // Window larger than the limit: the next part is read immediately, without waiting for a
        // signal.
        if (await this.readOnce(session)) {
          this.again = true;
        }
        current = "notify";
      } while (this.again && this.session === session);
    } catch (error) {
      if (this.session === session) {
        this.session = undefined;
      }
      session.close(error instanceof Error ? error : new Error(String(error)));
    } finally {
      this.reading = false;
      this.target.checkDrift();
    }
    // A notification or a new session's `LISTEN` arrived while the previous one was reading: read
    // once more.
    if (this.again && this.session && this.session !== session) {
      void this.read("listening");
    }
  }

  /** Return true to continue a truncated page or rebase a stalled cursor. */
  private async readOnce(session: PostgresListenerSession): Promise<boolean> {
    const timeout = this.options.read_timeout_ms;
    const now = performance.now();
    if (this.lastId === undefined || now - this.lastReadOk > this.options.reset_after_ms) {
      // Start or return after long idleness: the lease is cleared, the position is the current
      // snapshot.
      const [row] = await session.query<{ xip: string[]; epoch: string; last_id: string }>(
        START_SQL,
        [],
        timeout,
      );
      this.target.resetLease();
      this.target.setEpoch(row!.epoch);
      this.position(BigInt(row!.last_id), row!.xip);
      this.degraded = false;
      this.markSynced(session);
      return false;
    }
    const limit = this.options.window_max_rows;
    const rows = await session.query<JournalRow>(
      JOURNAL_SQL,
      [this.lastId.toString(), this.pending, limit],
      timeout,
    );
    const head = rows[0]!;
    if (this.target.setEpoch(head.epoch)) {
      // The database was recreated or restored: L1 and the lease are cleared, the old life's
      // journal is not needed.
      const [start] = await session.query<{ xip: string[]; last_id: string }>(
        START_SQL,
        [],
        timeout,
      );
      this.position(BigInt(start!.last_id), start!.xip);
      this.degraded = false;
      this.markSynced(session);
      return false;
    }
    const rowsRead = rows.filter((row) => row.id !== null);
    const truncated = rowsRead.length >= limit;
    const pending = new Set(this.pending);
    let lastId = this.lastId;
    for (const row of rowsRead) {
      const id = BigInt(row.id!);
      if (id > lastId) {
        lastId = id;
      }
      if (this.seen.has(row.id!)) {
        continue;
      }
      if (row.xid !== null && pending.has(row.xid)) {
        this.seen.add(row.id!);
      }
      const tags = row.tags ?? [];
      const versions = row.versions ?? [];
      this.target.applyJournal(tags.map((tag, i) => [tag, versions[i]!] as const));
      this.metric("cache_versions_lag_seconds", Math.max(0, row.age ?? 0));
    }
    this.metric("cache_versions_window_rows", rowsRead.length);
    const progressed = lastId > this.lastId;
    if (truncated && !progressed) {
      // Late commits filled the whole page below the cursor. Retrying would
      // return the same page forever. Rebase and discard all leased versions
      // so even changes skipped by the new snapshot are read from the database.
      this.lastId = undefined;
      this.degraded = true;
      return true;
    }
    if (truncated) {
      // Unread rows are those with `id` greater than the last read one, or (if the limit was taken
      // by rows of past transactions) rows of transactions from the previous list: it is kept.
      this.lastId = lastId;
      this.pending = [...new Set([...this.pending, ...head.xip])];
      this.degraded = true;
    } else {
      this.position(lastId, head.xip);
      this.degraded = false;
    }
    this.markSynced(session);
    return truncated && progressed;
  }

  private position(lastId: bigint, xip: readonly string[]) {
    this.lastId = lastId;
    this.pending = [...xip];
    this.seen.clear();
  }

  private markSynced(session: PostgresListenerSession) {
    this.lastReadOk = performance.now();
    if (this.session === session) {
      this.synced = true;
    }
  }

  async close(): Promise<void> {
    this.closed = true;
    clearInterval(this.ticker);
    clearTimeout(this.restartTimer);
    await this.listener?.unlisten();
    this.session = undefined;
  }
}
