import type { CacheEntry } from "../types.js";
import type { VersionLease } from "./VersionLease.js";
import type { VersionStore } from "../store/CacheStore.js";
import type { Sessions, CacheSession } from "../session/CacheSession.js";
import type { CacheMetricSink } from "../metrics.js";
export class VersionSnapshots<C extends object> {
  private readonly refreshQueue = new Set<string>();
  private readonly refreshing = new Set<string>();
  private refreshScheduled = false;
  constructor(
    private readonly lease: VersionLease,
    private readonly versionStore: VersionStore,
    private readonly sessions: Sessions<C>,
    private readonly metric: CacheMetricSink,
  ) {}
  /**
   * Tag versions for the session: the request snapshot, otherwise the process lease (if `lease`),
   * otherwise `cache.tag_versions`. The database response is put into the snapshot and into the
   * lease.
   */
  async versions(
    session: CacheSession<C>,
    tags: readonly string[],
    lease = true,
  ): Promise<[string, string][]> {
    const snapshot = session.snapshot;
    const leased = session.leased;
    const missing = this.fromLease(session, tags, lease);
    if (missing.length) {
      this.remember(snapshot, leased, await this.readVersions(missing, session.written));
    }
    return tags.map((tag) => [tag, snapshot.get(tag)!]);
  }
  /**
   * Reading versions from the database bypassing the lease: registered in the in-flight reads
   * table, so a journal row that arrives during the `SELECT` is not lost.
   */
  private async readVersions(tags: readonly string[], fresh = false): Promise<[string, string][]> {
    const read = this.lease.begin(tags);
    try {
      const result = await this.sessions.outside(() =>
        fresh ? this.versionStore.readSnapshot(read.tags) : this.versionStore.read(read.tags),
      );
      return this.lease.end(read, result);
    } finally {
      this.lease.release(read);
    }
  }
  /**
   * Puts the database response into the snapshot. A version from the lease yields to the version
   * from the database (it was requested by `versionLease: false`); a version read from the database
   * does not change within the snapshot.
   */
  private remember(
    snapshot: Map<string, string>,
    leased: Set<string>,
    read: readonly (readonly [string, string])[],
  ) {
    for (const [tag, version] of read) {
      if (!snapshot.has(tag) || leased.delete(tag)) {
        snapshot.set(tag, version);
      }
    }
  }
  /**
   * Moves versions from the lease into the snapshot and returns the tags that must be fetched from
   * the database. The lifetime of a version in the lease depends on the journal channel state.
   * After a write in this session the lease is not used: the change could have been made by another
   * process whose signal has not arrived yet.
   */
  private fromLease(session: CacheSession<C>, tags: readonly string[], lease: boolean): string[] {
    const snapshot = session.snapshot;
    const missing: string[] = [];
    for (const tag of new Set(tags)) {
      if (snapshot.has(tag)) {
        // `versionLease: false` does not trust a version that the snapshot took from the lease.
        if (!lease && session.leased.has(tag)) {
          missing.push(tag);
        }
        continue;
      }
      if (!lease || session.written) {
        missing.push(tag);
        continue;
      }
      const leased = this.lease.get(tag);
      if (leased === undefined) {
        missing.push(tag);
        continue;
      }
      snapshot.set(tag, leased);
      session.leased.add(tag);
    }
    return missing;
  }
  /**
   * Tags that diverge after loading (`afterLoadMismatch: "return"`): their versions in the lease
   * are refreshed in the background.
   */
  refreshDiverging(entry: CacheEntry, session: CacheSession<C>) {
    for (const [tag, version] of entry.d) {
      if (session.snapshot.get(tag) !== version) {
        this.scheduleRefresh(tag);
      }
    }
  }
  /** Background re-reading of versions: tags of one tick go out in a single `SELECT`. */
  private scheduleRefresh(tag: string) {
    if (this.refreshing.has(tag)) {
      return;
    }
    this.refreshing.add(tag);
    this.refreshQueue.add(tag);
    if (this.refreshScheduled) {
      return;
    }
    this.refreshScheduled = true;
    this.sessions.outside(() => setImmediate(() => this.flushRefresh()));
  }
  /**
   * A background read error (including a synchronous one from the store) is only counted: it must
   * not become an unhandled rejection or an exception in `setImmediate`.
   */
  private flushRefresh() {
    this.refreshScheduled = false;
    const tags = [...this.refreshQueue];
    this.refreshQueue.clear();
    if (!tags.length) {
      return;
    }
    const done = () => tags.forEach((tag) => this.refreshing.delete(tag));
    void Promise.resolve()
      .then(() => this.readVersions(tags))
      .then(() => this.metric("cache_version_lease_refresh_total", 1, { result: "ok" }))
      .catch(() => this.metric("cache_version_lease_refresh_total", 1, { result: "error" }))
      .finally(done);
  }
}
