import { argsHash } from "./keys.js";
import { encode } from "./codec.js";
import { CacheSession } from "./session/CacheSession.js";
import { DependencyScope } from "./scope/DependencyScope.js";
import { InvalidationScope } from "./scope/InvalidationScope.js";
import { ProcessCache } from "./l1/ProcessCache.js";
import { VersionLease, type VersionChannelState } from "./lease/VersionLease.js";
import { CacheNotifier } from "./notifier/CacheNotifier.js";
import type { CacheStores, ValueStore, VersionStore } from "./store/CacheStore.js";
import {
  resolveCacheOptions,
  type CachedQuery,
  type CacheEntry,
  type CacheOptions,
  type CacheOptionsInput,
} from "./types.js";
import { metric } from "./metrics.js";
import type { ReadWave } from "./wave.js";
import { AsyncLocalStorage } from "node:async_hooks";
/** Part of a `getMany` batch: dependencies collected inside `fn` go only to the `indices` keys. */
export type RunFor = <R>(indices: readonly number[], fn: () => Promise<R>) => Promise<R>;
/** Loading a batch of misses; an `Error` in place of a value rejects only that key. */
export type LoadMany<A, T> = (
  missing: readonly A[],
  runFor: RunFor,
) => Promise<readonly (T | Error)[]>;
/**
 * Test mode: cache rule violations throw an error instead of only making the response incomplete.
 */
const strictCache = () => process.env.NODE_ENV === "test" || process.env.CACHE_STRICT === "1";
let workflowActive = () => false;
const liveStorage = new AsyncLocalStorage<CacheLiveReason>();
export function setCacheWorkflowGuard(guard: () => boolean) {
  workflowActive = guard;
}
/**
 * The reason why context reads must be live; passed on to broker calls. `no-store` makes all reads
 * live; `workflow` makes all of them live except reference reads (`workflowRead: "cached"`). A
 * transaction is not part of this: it only affects reads through its own TransactionManager
 * (@Cacheable). The invalidation tag store is open in any transaction of the manager and therefore
 * does not make reads live either.
 */
export type CacheLiveReason = "no-store" | "workflow";
export class Cache {
  /** All reads inside fn, including nested ones and broker calls, go to the source. */
  static noStore<T>(fn: () => T): T {
    return liveStorage.run("no-store", fn);
  }
  /**
   * Reads inside fn follow the workflow rule, as in a DBOS workflow body: the receiver of a
   * broker call from a workflow of another runtime (the DBOS context does not cross HTTP). Inside
   * `Cache.noStore` the scope stays `no-store`.
   */
  static workflowReads<T>(fn: () => T): T {
    return liveStorage.getStore() === "no-store" ? fn() : liveStorage.run("workflow", fn);
  }
  /**
   * The reason for a live read. With a read definition, the `workflow` reason does not apply to a
   * reference read (`workflowRead: "cached"`); without a definition it is the context reason for a
   * broker call.
   */
  static liveReason(definition?: Pick<CachedQuery<never>, "workflowRead">): CacheLiveReason | null {
    if (process.env.CACHE_FORCE_NO_STORE === "1") {
      return "no-store";
    }
    const scoped = liveStorage.getStore();
    if (scoped === "no-store") {
      return "no-store";
    }
    if (scoped === "workflow" || workflowActive()) {
      return definition?.workflowRead === "cached" ? null : "workflow";
    }
    return null;
  }
  private readonly l1 = new Map<string, ProcessCache>();
  private readonly flights = new Map<string, Promise<CacheEntry>>();
  /** L1 entries not yet admitted to L2 (`l2Admission: "second-read"`). */
  private readonly pendingAdmission = new WeakSet<CacheEntry>();
  private readonly refreshQueue = new Set<string>();
  private readonly refreshing = new Set<string>();
  private refreshScheduled = false;
  readonly options: CacheOptions;
  readonly lease: VersionLease;
  readonly values: ValueStore;
  readonly versionStore: VersionStore;
  private readonly notifier: CacheNotifier;
  /** Database epoch (`cache.epoch`); while it is unknown, L2 is not used. */
  private currentEpoch?: string;
  constructor(stores: CacheStores, options: CacheOptionsInput = {}) {
    this.options = resolveCacheOptions(options);
    this.values = stores.values;
    this.versionStore = stores.versions;
    this.currentEpoch = stores.epoch;
    this.lease = new VersionLease({
      aliveMaxAgeMs: this.options.versions.alive_max_age_ms,
      deadLeaseMs: this.options.versions.dead_lease_ms,
      maxTags: this.options.version_lease_max_tags,
      driftGraceMs: this.options.versions.tick_ms + 1000,
    });
    const send = stores.versions.notify?.bind(stores.versions);
    this.notifier = new CacheNotifier(send, this.options.versions.notify_coalesce_ms);
  }
  /** Stops signal coalescing (process shutdown, tests). */
  close() {
    this.notifier.close();
  }
  get epoch(): string | undefined {
    return this.currentEpoch;
  }
  /**
   * Database epoch. An epoch different from the known one means the database was recreated or
   * restored: L1 and the lease are cleared, L2 switches to the namespace of the new epoch. Returns
   * `true` on change.
   */
  setEpoch(epoch: string): boolean {
    if (this.currentEpoch === epoch) {
      return false;
    }
    const changed = this.currentEpoch !== undefined;
    this.currentEpoch = epoch;
    if (changed) {
      this.l1.clear();
      this.lease.clear();
      metric("cache_epoch_changes_total", 1);
    }
    return changed;
  }
  /** The state of the journal channel defines the lease rule. */
  setChannelState(state: () => VersionChannelState) {
    this.lease.state = state;
  }
  /** Rows of the `cache.tag_changes` journal (process channel). */
  applyJournal(versions: readonly (readonly [string, string])[]) {
    this.lease.applyJournal(versions);
  }
  /** Lease cleanup: channel start or return after idleness. */
  resetLease() {
    this.lease.clear();
  }
  checkDrift() {
    this.lease.checkDrift();
  }
  /**
   * Versions of one's own change after commit: the change is visible in this process immediately.
   * `generation` is the lease generation before the bump statement.
   */
  applyOwn(versions: readonly (readonly [string, string])[], generation: number) {
    this.lease.applyOwn(versions, generation);
  }
  /**
   * Signal to other processes after a change is committed; signals of one coalescing window are a
   * single `NOTIFY`.
   */
  signal() {
    if (this.options.mode !== "off") {
      this.notifier.signal();
    }
  }
  /** Namespace of L2 entries: build and database epoch. */
  private l2Key(key: string): string | undefined {
    return this.currentEpoch === undefined
      ? undefined
      : `c:${this.options.namespace}:${this.currentEpoch}:${key}`;
  }
  /** L2 is available: the epoch is known and the Upstash breaker is closed. */
  private l2(key: string): string | undefined {
    return this.values.isAvailable?.() === false ? undefined : this.l2Key(key);
  }
  touch(...tags: string[]) {
    InvalidationScope.touch(...tags);
  }
  expireAt(time: number) {
    DependencyScope.current()?.expireAt(time);
  }
  async depend(tag: string) {
    const scope = DependencyScope.current();
    if (!scope) {
      return;
    }
    const session = CacheSession.current();
    if (!session || this.bypass()) {
      scope.markIncomplete(this.bypassReason() ?? "no-session");
      return;
    }
    try {
      scope.merge({
        d: await this.versions(session, [tag]),
        u: Number.MAX_SAFE_INTEGER,
        complete: true,
      });
    } catch {
      scope.markIncomplete("versions");
    }
  }
  /**
   * `storeFree` is a `localOnly` request without tags: it needs neither versions nor L2, so `mode:
   * off` does not disable it. The Upstash breaker disables only L2. Live-read reasons always apply.
   */
  private bypassReason(
    storeFree = false,
    definition?: Pick<CachedQuery<never>, "workflowRead">,
  ): string | null {
    if (this.options.mode === "off" && !storeFree) {
      return "off";
    }
    return Cache.liveReason(definition);
  }
  private bypass(storeFree = false, definition?: Pick<CachedQuery<never>, "workflowRead">) {
    return this.bypassReason(storeFree, definition) !== null;
  }
  /**
   * A live read of a single call: the cache is neither read nor written. Inside a parent fill, the
   * versions of declared tags are captured before loading; TTL and null policy are inherited from
   * the parent.
   */
  async live<A, T>(def: CachedQuery<A>, args: A, load: () => Promise<T>): Promise<T> {
    const parent = DependencyScope.current();
    metric("cache_requests_total", 1, {
      service: def.service,
      query: def.name,
      level: "source",
      result: "bypass",
      reason: "no-store",
    });
    if (!parent) {
      return load();
    }
    const session = CacheSession.current();
    if (!session || this.bypass(false, def)) {
      parent.markIncomplete(this.bypassReason(false, def) ?? "no-session");
      return load();
    }
    const validUntil = Date.now() + (def.ttlSeconds ?? this.options.default_ttl_seconds) * 1000;
    try {
      parent.merge({
        d: await this.versions(session, def.tags(session.context, args), def.versionLease ?? true),
        u: validUntil,
        complete: true,
      });
    } catch {
      parent.markIncomplete("versions");
    }
    const value = await load();
    if (value == null && !def.cacheNull) {
      parent.markIncomplete("null");
    }
    return value;
  }
  /**
   * A read inside a transaction of its own source: it may see uncommitted writes, so the
   * cache is neither read nor written, and the parent becomes incomplete.
   */
  async uncached<A, T>(def: CachedQuery<A>, reason: string, load: () => Promise<T>): Promise<T> {
    DependencyScope.current()?.markIncomplete(reason);
    metric("cache_requests_total", 1, {
      service: def.service,
      query: def.name,
      level: "source",
      result: "bypass",
      reason,
    });
    return load();
  }
  /**
   * Tag versions for the session: the request snapshot, otherwise the process lease (if `lease`),
   * otherwise `cache.tag_versions`. The database response is put into the snapshot and into the
   * lease.
   */
  private async versions(
    session: CacheSession,
    tags: readonly string[],
    lease = true,
  ): Promise<[string, string][]> {
    const snapshot = session.snapshot;
    const leased = session.leased;
    const missing = this.fromLease(session, tags, lease);
    if (missing.length) {
      this.remember(snapshot, leased, await this.readVersions(missing));
    }
    return tags.map((tag) => [tag, snapshot.get(tag)!]);
  }
  /**
   * Reading versions from the database bypassing the lease: registered in the in-flight reads
   * table, so a journal row that arrives during the `SELECT` is not lost.
   */
  async readVersions(tags: readonly string[]): Promise<[string, string][]> {
    const read = this.lease.begin(tags);
    try {
      const result = await CacheSession.outside(() => this.versionStore.read(read.tags));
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
  private fromLease(session: CacheSession, tags: readonly string[], lease: boolean): string[] {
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
  private refreshDiverging(entry: CacheEntry, session: CacheSession) {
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
    CacheSession.outside(() => setImmediate(() => this.flushRefresh()));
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
      .then(() => metric("cache_version_lease_refresh_total", 1, { result: "ok" }))
      .catch(() => metric("cache_version_lease_refresh_total", 1, { result: "error" }))
      .finally(done);
  }
  private fresh(entry: CacheEntry) {
    return Date.now() < entry.u - this.options.clock_skew_ms;
  }
  private async valid(entry: CacheEntry, session: CacheSession, lease = true) {
    if (!this.fresh(entry)) {
      return false;
    }
    if (!entry.d.length) {
      return true;
    }
    const versions = new Map(
      await this.versions(
        session,
        entry.d.map(([tag]) => tag),
        lease,
      ),
    );
    return entry.d.every(([tag, version]) => versions.get(tag) === version);
  }
  /**
   * Checks nesting and tag ownership. A read invoked while another read's scope is active throws in
   * tests, otherwise it makes the parent incomplete (`nested-query`). A tag with a foreign prefix
   * in `tags()` is a definition error: foreign tags arrive only via an envelope.
   */
  private guard<A>(
    def: CachedQuery<A>,
    parent: DependencyScope | undefined,
    tags?: readonly string[],
  ) {
    const labels = { service: def.service, query: def.name };
    if (parent?.kind === "read") {
      metric("cache_nested_query_total", 1, labels);
      if (strictCache()) {
        throw new Error(`CACHE_NESTED_QUERY:${def.service}:${def.name}`);
      }
      parent.markIncomplete("nested-query");
    }
    const foreign = tags?.find((tag) => !tag.startsWith(`${def.service}:`));
    if (foreign !== undefined) {
      metric("cache_foreign_tag_total", 1, labels);
      if (strictCache()) {
        throw new Error(`CACHE_FOREIGN_TAG:${def.service}:${foreign}`);
      }
      return false;
    }
    return true;
  }
  /**
   * `leave` (read wave) is called when a read stops waiting for the cache and starts waiting for
   * a load: its own (then `load` has already been called) or another one with the same key.
   */
  async get<A, T>(
    def: CachedQuery<A>,
    args: A,
    load: () => Promise<T>,
    leave?: () => void,
  ): Promise<T> {
    if (!CacheSession.current()) {
      return CacheSession.run(() => this.get(def, args, load, leave));
    }
    const reason = def.uncachedReason?.(args);
    if (reason) {
      return this.uncached(def, reason, load);
    }
    const parent = DependencyScope.current();
    const session = CacheSession.current()!;
    const generation = session.generation;
    const labels = { service: def.service, query: def.name };
    const context = session.context;
    const lease = def.versionLease ?? true;
    let tags: readonly string[] | undefined;
    try {
      tags = def.tags(context, args);
    } catch {
      /* a tag error leads to reading the source below, as before */
    }
    if (!this.guard(def, parent, tags)) {
      tags = undefined;
    }
    const storeFree = def.localOnly === true && tags?.length === 0;
    const bypass = (reason?: string) => {
      const why = reason ?? this.bypassReason(storeFree, def) ?? "error";
      parent?.markIncomplete(why);
      metric("cache_requests_total", 1, {
        ...labels,
        level: "source",
        result: "bypass",
        reason: why,
      });
      return load();
    };
    if (this.bypass(storeFree, def)) {
      return bypass();
    }
    let scope: string | null = null;
    if (def.scope !== "global") {
      const id = def.scope === "organization" ? context.organizationId : context.projectId;
      if (!id) {
        throw new Error("CACHE_SCOPE_REQUIRED");
      }
      scope = id;
    }
    const vary = def.vary.map((k) => {
      if (!context[k]) {
        throw new Error(`CACHE_VARY_REQUIRED:${k}`);
      }
      return [k, context[k]];
    });
    if (!tags) {
      return bypass("tags");
    }
    const key = `${def.service}:${def.name}:v${def.version}:${argsHash(context.instanceId ? [context.instanceId, scope, vary, args] : [scope, vary, args])}`;
    const queryKey = `${def.service}:${def.name}`;
    let processCache = this.l1.get(queryKey);
    if (!processCache) {
      processCache = new ProcessCache(def.l1?.maxBytes ?? 8 * 1024 * 1024);
      this.l1.set(queryKey, processCache);
    }
    const compatible = (entry: CacheEntry) => {
      if (!def.compatibleHit) {
        return true;
      }
      try {
        return def.compatibleHit(args, entry.v, entry) === true;
      } catch {
        return false;
      }
    };
    const accept = (entry: CacheEntry, level: string): T => {
      metric("cache_requests_total", 1, {
        ...labels,
        level,
        result: entry.complete ? "hit" : "incomplete",
      });
      session.put(key, entry, generation);
      parent?.merge(entry);
      return entry.v as T;
    };
    const ownLoad = async (d: [string, string][]): Promise<CacheEntry<T>> => {
      const started = Date.now();
      const collector = new DependencyScope(
        started + (def.ttlSeconds ?? this.options.default_ttl_seconds) * 1000,
        this.options.max_deps,
        "read",
      );
      collector.merge({ d, u: collector.u, complete: true });
      try {
        const v = await DependencyScope.run(collector, load);
        if (v == null && !def.cacheNull) {
          collector.markIncomplete("null");
        }
        return { v, ...collector.envelope(), conflict: collector.conflict };
      } catch (error) {
        parent?.markIncomplete("load-error");
        throw error;
      } finally {
        metric("cache_fill_duration_seconds", (Date.now() - started) / 1000, labels);
      }
    };
    let declared: [string, string][];
    try {
      const memo = session.memo.get(key);
      if (
        memo &&
        this.fresh(memo) &&
        (!memo.complete || (await this.valid(memo, session, lease))) &&
        compatible(memo)
      ) {
        return accept(memo, "L0");
      }
      if (memo) {
        metric("cache_requests_total", 1, {
          ...labels,
          level: "L0",
          result: this.fresh(memo) ? "invalid" : "expired",
        });
      }
      const local = processCache.get(key);
      if (local && (await this.valid(local, session, lease)) && compatible(local)) {
        // Second read of an entry loaded by this process: now it is admitted to L2.
        if (this.pendingAdmission.delete(local)) {
          this.writeL2(key, local);
        }
        return accept(local, "L1");
      }
      if (local) {
        metric("cache_requests_total", 1, {
          ...labels,
          level: "L1",
          result: this.fresh(local) ? "invalid" : "expired",
        });
      }
      const l2Key = def.localOnly ? undefined : this.l2(key);
      if (l2Key) {
        // The value from Upstash and the versions of declared tags from the database are read in
        // parallel; an Upstash failure is an L2 miss, not a cache bypass.
        const [remote] = await Promise.all([
          this.values.read(l2Key).catch(() => null),
          this.versions(session, tags, lease),
        ]);
        if (remote && (await this.valid(remote, session, lease)) && compatible(remote)) {
          processCache.set(key, remote, Buffer.byteLength(encode(remote)));
          return accept(remote, "L2");
        }
        if (remote) {
          metric("cache_requests_total", 1, {
            ...labels,
            level: "L2",
            result: this.fresh(remote) ? "invalid" : "expired",
          });
        }
      }
      declared = await this.versions(session, tags, lease);
    } catch {
      return bypass("store-error");
    }
    metric("cache_requests_total", 1, { ...labels, level: "source", result: "miss" });
    const flightKey = `${key}:${argsHash(declared)}`;
    let flight = this.flights.get(flightKey);
    const owner = !flight;
    if (!flight) {
      flight = ownLoad(declared);
      this.flights.set(flightKey, flight);
    }
    let entry: CacheEntry;
    leave?.();
    try {
      entry = await flight;
    } catch (error) {
      parent?.markIncomplete("load-error");
      throw error;
    } finally {
      if (owner) {
        this.flights.delete(flightKey);
      }
    }
    let bytes = this.options.max_entry_bytes;
    if (entry.complete && !def.localOnly) {
      try {
        bytes = Buffer.byteLength(encode(entry));
        if (bytes > this.options.max_entry_bytes) {
          entry = { ...entry, complete: false, r: "too-large" };
        }
      } catch {
        entry = { ...entry, complete: false, r: "unserializable" };
      }
    } else if (entry.complete) {
      // localOnly is not written to L2, and the size is needed only for the L1 budget.
      try {
        bytes = Buffer.byteLength(encode(entry));
      } catch {
        /* a value that the codec cannot encode is treated as an entry of maximum size */
      }
    }
    if (!owner && !entry.complete) {
      metric("cache_flight_rejoin_total", 1, labels);
      entry = await ownLoad(declared);
    }
    if (entry.complete) {
      let valid = false;
      try {
        valid = await this.valid(entry, session, lease);
      } catch {
        /* fail open to source */
      }
      if (!valid) {
        if (def.afterLoadMismatch === "return") {
          // Process and source versions diverged (the tick has not arrived yet): the value is not
          // older than what the source would return without the cache, but it must not be stored
          // under the old versions.
          metric("cache_load_mismatch_total", 1, labels);
          this.refreshDiverging(entry, session);
          parent?.merge({ d: [], u: entry.u, complete: false, r: "load-mismatch" });
          return entry.v as T;
        }
        return bypass("load-mismatch");
      }
      if (owner) {
        processCache.set(key, entry, bytes);
        metric("cache_entry_bytes", bytes, labels);
        if (!def.localOnly) {
          if (def.l2Admission === "second-read") {
            this.pendingAdmission.add(entry);
          } else {
            this.writeL2(key, entry);
          }
        }
      }
    }
    // Transaction reads may be rolled back before the next read in this same request.
    if (!entry.conflict && entry.r !== "transaction") {
      session.put(key, entry, generation);
    }
    parent?.merge(entry);
    return entry.v as T;
  }
  private writeL2(key: string, entry: CacheEntry) {
    const l2Key = this.l2(key);
    if (l2Key) {
      void this.values.write(l2Key, entry).catch(() => {});
    }
  }
  /**
   * Batch read: misses of one tick go out in a single `loadMany` call. Dependencies collected
   * inside `loadMany` outside `runFor` go to all keys of the batch; inside `runFor(indices, fn)` —
   * only to the `indices` keys. An `Error` in place of a value rejects only its own key; a rejected
   * key is not stored. An exception from `loadMany` rejects the whole batch.
   */
  async getMany<A, T>(
    def: CachedQuery<A>,
    args: readonly A[],
    loadMany: LoadMany<A, T>,
    options: { wave?: ReadWave } = {},
  ): Promise<T[]> {
    const run = () => Promise.all(this.batch(def, args, loadMany, undefined, options.wave));
    return CacheSession.current() ? run() : CacheSession.run(run);
  }
  /**
   * Like `getMany`, but a key error is returned in its place (the DataLoader batch function
   * contract). `scopes[i]` is the scope that requested key `i`: the key's record is merged into it,
   * not into the scope in which DataLoader runs the batch (the context of the first caller). With
   * `wave`, the miss batch is started together with the batches of the other groups of the wave
   * (`ReadWave`).
   */
  async getManySettled<A, T>(
    def: CachedQuery<A>,
    args: readonly A[],
    loadMany: LoadMany<A, T>,
    scopes?: readonly (DependencyScope | undefined)[],
    wave?: ReadWave,
  ): Promise<(T | Error)[]> {
    const run = () =>
      Promise.all(
        this.batch(def, args, loadMany, scopes, wave).map((pending) =>
          pending.catch((error: unknown) =>
            error instanceof Error ? error : new Error(String(error)),
          ),
        ),
      );
    return CacheSession.current() ? run() : CacheSession.run(run);
  }
  private batch<A, T>(
    def: CachedQuery<A>,
    args: readonly A[],
    loadMany: LoadMany<A, T>,
    scopes?: readonly (DependencyScope | undefined)[],
    wave?: ReadWave,
  ) {
    const pending: {
      scope?: DependencyScope;
      arg: A;
      resolve: (value: T) => void;
      reject: (error: unknown) => void;
    }[] = [];
    let scheduled = false;
    const maxDeps = this.options.max_deps;
    const enqueue = (arg: A) =>
      new Promise<T>((resolve, reject) => {
        pending.push({ arg, resolve, reject, scope: DependencyScope.current() });
        if (scheduled) {
          return;
        }
        scheduled = true;
        const flush = () => {
          scheduled = false;
          const batch = pending.splice(0);
          const shared = new DependencyScope(Number.MAX_SAFE_INTEGER, maxDeps, "read");
          const parts = batch.map((): DependencyScope[] => []);
          const runFor: RunFor = (indices, fn) => {
            const part = new DependencyScope(Number.MAX_SAFE_INTEGER, maxDeps, "read");
            for (const index of indices) {
              parts[index]?.push(part);
            }
            return DependencyScope.run(part, fn);
          };
          // A synchronous exception from `loadMany` rejects the batch, not the neighbouring groups
          // of the wave.
          new Promise<readonly (T | Error)[]>((resolve) =>
            resolve(
              DependencyScope.run(shared, () =>
                loadMany(
                  batch.map((item) => item.arg),
                  runFor,
                ),
              ),
            ),
          )
            .then((values) => {
              if (values.length !== batch.length) {
                throw new Error("CACHE_BATCH_LENGTH");
              }
              const common = shared.dependencies();
              batch.forEach((item, i) => {
                item.scope?.merge(common);
                for (const part of parts[i]!) {
                  item.scope?.merge(part.dependencies());
                }
                const value = values[i];
                if (value instanceof Error) {
                  item.reject(value);
                } else {
                  item.resolve(value as T);
                }
              });
            })
            .catch((error) => batch.forEach((item) => item.reject(error)));
        };
        if (wave) {
          wave.submit(flush);
        } else {
          setImmediate(flush);
        }
      });
    return args.map((arg, i) => {
      const read = wave
        ? () =>
            wave.track((leave) =>
              this.get(
                def,
                arg,
                () => {
                  leave();
                  return enqueue(arg);
                },
                leave,
              ),
            )
        : () => this.get(def, arg, () => enqueue(arg));
      if (!scopes) {
        return read();
      }
      const caller = scopes[i];
      return caller ? DependencyScope.run(caller, read) : DependencyScope.outside(read);
    });
  }
}
