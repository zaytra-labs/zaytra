import { argsHash, queryKeyFor } from "./keys.js";
import { prepareEntry, encodeEntry, entryBytes, type EncodedEntry } from "./codec.js";
import { Sessions, type CacheSession } from "./session/CacheSession.js";
import { DependencyScope, DependencyScopes } from "./scope/DependencyScope.js";
import { InvalidationScope } from "./scope/InvalidationScope.js";
import { ProcessCache } from "./l1/ProcessCache.js";
import { VersionLease, type VersionChannelState } from "./lease/VersionLease.js";
import { CacheNotifier } from "./notifier/CacheNotifier.js";
import type { CacheStores, ValueStore, VersionStore } from "./store/CacheStore.js";
import {
  resolveCacheOptions,
  type CacheContext,
  type CachedQuery,
  type CacheEntry,
  type CacheOptions,
  type CacheOptionsInput,
} from "./types.js";
import { VersionSnapshots } from "./lease/VersionSnapshots.js";
import { batchRead, type LoadMany } from "./batch.js";
import type { ReadWave } from "./wave.js";
import { AsyncLocalStorage } from "node:async_hooks";
export class Cache<C extends object = CacheContext> {
  readonly dependencies = new DependencyScopes();
  readonly invalidations = new InvalidationScope();
  readonly sessions: Sessions<C>;
  private readonly liveStorage = new AsyncLocalStorage<boolean>();
  noStore<T>(fn: () => T): T {
    return this.liveStorage.run(true, fn);
  }
  private readonly snapshots: VersionSnapshots<C>;
  private readonly l1 = new Map<string, ProcessCache>();
  private readonly flights = new Map<string, Promise<ReturnType<typeof prepareEntry>>>();
  /** L1 entries not yet admitted to L2 (`l2Admission: "second-read"`). */
  private readonly pendingAdmission = new WeakMap<CacheEntry, EncodedEntry>();
  readonly options: CacheOptions;
  readonly lease: VersionLease;
  readonly values: ValueStore;
  readonly versionStore: VersionStore;
  private readonly notifier: CacheNotifier;
  /** Database epoch (`cache.epoch`); while it is unknown, L2 is not used. */
  private currentEpoch?: string;
  constructor(stores: CacheStores, options: CacheOptionsInput = {}) {
    this.options = resolveCacheOptions(options);
    this.sessions = new Sessions(this.options.metric);
    this.values = stores.values;
    this.versionStore = stores.versions;
    this.currentEpoch = stores.epoch;
    this.lease = new VersionLease(
      {
        aliveMaxAgeMs: this.options.versions.alive_max_age_ms,
        deadLeaseMs: this.options.versions.dead_lease_ms,
        maxTags: this.options.version_lease_max_tags,
        driftGraceMs: this.options.versions.tick_ms + 1000,
      },
      this.options.metric,
    );
    this.snapshots = new VersionSnapshots(
      this.lease,
      this.versionStore,
      this.sessions,
      this.options.metric,
    );
    const send = stores.versions.notify?.bind(stores.versions);
    this.notifier = new CacheNotifier(
      send,
      this.options.versions.notify_coalesce_ms,
      this.options.metric,
    );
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
      this.options.metric("cache_epoch_changes_total", 1);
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
  /** Publish committed changes only after the transaction succeeds. */
  afterCommit(versions: readonly (readonly [string, string])[], generation: number) {
    this.applyOwn(versions, generation);
    if (versions.length) {
      this.signal();
    }
    this.sessions.current()?.afterWrite();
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
    this.invalidations.touch(...tags);
  }
  expireAt(time: number) {
    this.dependencies.current()?.expireAt(time);
  }
  async depend(tag: string) {
    const scope = this.dependencies.current();
    if (!scope) {
      return;
    }
    const session = this.sessions.current();
    if (!session || this.bypass()) {
      scope.markIncomplete(this.bypassReason() ?? "no-session");
      return;
    }
    try {
      scope.merge({
        d: await this.snapshots.versions(session, [tag]),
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
  private bypassReason(storeFree = false): string | null {
    if (this.options.mode === "off" && !storeFree) {
      return "off";
    }
    return this.liveStorage.getStore() || this.options.bypass?.() ? "no-store" : null;
  }
  private bypass(storeFree = false) {
    return this.bypassReason(storeFree) !== null;
  }
  /**
   * A live read of a single call: the cache is neither read nor written. Inside a parent fill, the
   * versions of declared tags are captured before loading; TTL and null policy are inherited from
   * the parent.
   */
  async live<A, T>(def: CachedQuery<A, C>, args: A, load: () => Promise<T>): Promise<T> {
    const parent = this.dependencies.current();
    this.options.metric("cache_requests_total", 1, {
      service: def.service,
      query: def.name,
      level: "source",
      result: "bypass",
      reason: "no-store",
    });
    if (!parent) {
      return load();
    }
    const session = this.sessions.current();
    if (!session || this.bypass(false)) {
      parent.markIncomplete(this.bypassReason(false) ?? "no-session");
      return load();
    }
    const validUntil = Date.now() + (def.ttlSeconds ?? this.options.default_ttl_seconds) * 1000;
    try {
      parent.merge({
        d: await this.snapshots.versions(
          session,
          def.tags(session.context, args),
          def.versionLease ?? true,
        ),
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
  async uncached<A, T>(def: CachedQuery<A, C>, reason: string, load: () => Promise<T>): Promise<T> {
    this.dependencies.current()?.markIncomplete(reason);
    this.options.metric("cache_requests_total", 1, {
      service: def.service,
      query: def.name,
      level: "source",
      result: "bypass",
      reason,
    });
    return load();
  }
  private fresh(entry: CacheEntry) {
    return Date.now() < entry.u - this.options.clock_skew_ms;
  }
  private async valid(entry: CacheEntry, session: CacheSession<C>, lease = true) {
    if (!this.fresh(entry)) {
      return false;
    }
    if (!entry.d.length) {
      return true;
    }
    const versions = new Map(
      await this.snapshots.versions(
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
    def: CachedQuery<A, C>,
    parent: DependencyScope | undefined,
    tags?: readonly string[],
  ) {
    const labels = { service: def.service, query: def.name };
    if (parent?.kind === "read") {
      this.options.metric("cache_nested_query_total", 1, labels);
      if (this.options.strict) {
        throw new Error(`CACHE_NESTED_QUERY:${def.service}:${def.name}`);
      }
      parent.markIncomplete("nested-query");
    }
    const foreign = tags?.find((tag) => !tag.startsWith(`${def.service}:`));
    if (foreign !== undefined) {
      this.options.metric("cache_foreign_tag_total", 1, labels);
      if (this.options.strict) {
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
    def: CachedQuery<A, C>,
    args: A,
    load: () => Promise<T>,
    leave?: () => void,
  ): Promise<T> {
    if (!this.sessions.current()) {
      return this.sessions.run(() => this.get(def, args, load, leave));
    }
    const reason = def.uncachedReason?.(args);
    if (reason) {
      return this.uncached(def, reason, load);
    }
    const parent = this.dependencies.current();
    const session = this.sessions.current()!;
    const generation = session.generation;
    const epoch = this.epoch;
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
      const why = reason ?? this.bypassReason(storeFree) ?? "error";
      parent?.markIncomplete(why);
      this.options.metric("cache_requests_total", 1, {
        ...labels,
        level: "source",
        result: "bypass",
        reason: why,
      });
      return load();
    };
    if (this.bypass(storeFree)) {
      return bypass();
    }
    const key = queryKeyFor(def, context, args);
    if (!tags) {
      return bypass("tags");
    }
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
        const copy = structuredClone(entry);
        return def.compatibleHit(args, copy.v, copy) === true;
      } catch {
        return false;
      }
    };
    const accept = (entry: CacheEntry, level: string): T => {
      this.options.metric("cache_requests_total", 1, {
        ...labels,
        level,
        result: entry.complete ? "hit" : "incomplete",
      });
      session.put(key, entry, generation);
      parent?.merge(entry);
      return structuredClone(entry.v) as T;
    };
    const ownLoad = async (d: [string, string][]): Promise<CacheEntry<T>> => {
      const started = Date.now();
      const collector = new DependencyScope(
        started + (def.ttlSeconds ?? this.options.default_ttl_seconds) * 1000,
        this.options.max_deps,
        "read",
        this.options.metric,
      );
      collector.merge({ d, u: collector.u, complete: true });
      try {
        const v = await this.dependencies.run(collector, load);
        if (v == null && !def.cacheNull) {
          collector.markIncomplete("null");
        }
        return { v, ...collector.envelope(), conflict: collector.conflict };
      } catch (error) {
        parent?.markIncomplete("load-error");
        throw error;
      } finally {
        this.options.metric("cache_fill_duration_seconds", (Date.now() - started) / 1000, labels);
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
        this.options.metric("cache_requests_total", 1, {
          ...labels,
          level: "L0",
          result: this.fresh(memo) ? "invalid" : "expired",
        });
      }
      const local = processCache.get(key);
      if (local && (await this.valid(local, session, lease)) && compatible(local)) {
        if (epoch !== this.epoch) {
          return bypass("epoch-change");
        }
        // Second read of an entry loaded by this process: now it is admitted to L2.
        const fields = this.pendingAdmission.get(local);
        if (fields) {
          this.pendingAdmission.delete(local);
          this.writeL2(key, local, fields);
        }
        return accept(local, "L1");
      }
      if (local) {
        this.options.metric("cache_requests_total", 1, {
          ...labels,
          level: "L1",
          result: this.fresh(local) ? "invalid" : "expired",
        });
      }
      const l2Key = def.localOnly ? undefined : this.l2(key);
      if (l2Key) {
        // The value from Upstash and the versions of declared tags from the database are read in
        // parallel; an Upstash failure is an L2 miss, not a cache bypass.
        session.l2Rtt++;
        const [remote] = await Promise.all([
          this.values.read(l2Key).catch(() => null),
          this.snapshots.versions(session, tags, lease),
        ]);
        if (remote && (await this.valid(remote, session, lease)) && compatible(remote)) {
          if (epoch !== this.epoch) {
            return bypass("epoch-change");
          }
          processCache.set(key, remote, remote.bytes ?? entryBytes(encodeEntry(remote)));
          return accept(remote, "L2");
        }
        if (remote) {
          this.options.metric("cache_requests_total", 1, {
            ...labels,
            level: "L2",
            result: this.fresh(remote) ? "invalid" : "expired",
          });
        }
      }
      declared = await this.snapshots.versions(session, tags, lease);
    } catch {
      return bypass("store-error");
    }
    this.options.metric("cache_requests_total", 1, { ...labels, level: "source", result: "miss" });
    const flightKey = `${epoch}:${key}:${argsHash(declared)}`;
    let flight = this.flights.get(flightKey);
    const owner = !flight;
    if (!flight) {
      flight = ownLoad(declared).then((entry) => prepareEntry(entry, this.options.max_entry_bytes));
      this.flights.set(flightKey, flight);
    }
    let prepared: ReturnType<typeof prepareEntry>;
    leave?.();
    try {
      prepared = await flight;
    } catch (error) {
      parent?.markIncomplete("load-error");
      throw error;
    } finally {
      if (owner) {
        this.flights.delete(flightKey);
      }
    }
    const { entry, bytes, fields } = prepared;
    if (!entry.complete) {
      if (!owner) {
        this.options.metric("cache_flight_rejoin_total", 1, labels);
        return bypass(entry.r ?? "incomplete");
      }
      parent?.merge(entry);
      return entry.v as T;
    }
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
        this.options.metric("cache_load_mismatch_total", 1, labels);
        this.snapshots.refreshDiverging(entry, session);
        parent?.merge({ d: [], u: entry.u, complete: false, r: "load-mismatch" });
        return structuredClone(entry.v) as T;
      }
      return bypass("load-mismatch");
    }
    if (epoch !== this.epoch) {
      return bypass("epoch-change");
    }
    if (owner) {
      processCache.set(
        key,
        entry,
        !def.localOnly && def.l2Admission === "second-read" ? bytes * 2 : bytes,
      );
      this.options.metric("cache_entry_bytes", bytes, labels);
      if (!def.localOnly && fields) {
        if (def.l2Admission === "second-read") {
          this.pendingAdmission.set(entry, fields);
        } else {
          this.writeL2(key, entry, fields);
        }
      }
    }
    session.put(key, entry, generation);
    parent?.merge(entry);
    return structuredClone(entry.v) as T;
  }
  private writeL2(key: string, entry: CacheEntry, fields: EncodedEntry) {
    const l2Key = this.l2(key);
    if (l2Key) {
      const session = this.sessions.current();
      if (session) {
        session.l2Rtt++;
      }
      void this.values.write(l2Key, entry, fields).catch(() => {});
    }
  }
  /**
   * Batch read: misses of one tick go out in a single `loadMany` call. Dependencies collected
   * inside `loadMany` outside `runFor` go to all keys of the batch; inside `runFor(indices, fn)` —
   * only to the `indices` keys. An `Error` in place of a value rejects only its own key; a rejected
   * key is not stored. An exception from `loadMany` rejects the whole batch.
   */
  async getMany<A, T>(
    def: CachedQuery<A, C>,
    args: readonly A[],
    loadMany: LoadMany<A, T>,
    options: { wave?: ReadWave } = {},
  ): Promise<T[]> {
    const run = () => Promise.all(batchRead(this, def, args, loadMany, undefined, options.wave));
    return this.sessions.current() ? run() : this.sessions.run(run);
  }
  /**
   * Like `getMany`, but a key error is returned in its place (the DataLoader batch function
   * contract). `scopes[i]` is the scope that requested key `i`: the key's record is merged into it,
   * not into the scope in which DataLoader runs the batch (the context of the first caller). With
   * `wave`, the miss batch is started together with the batches of the other groups of the wave
   * (`ReadWave`).
   */
  async getManySettled<A, T>(
    def: CachedQuery<A, C>,
    args: readonly A[],
    loadMany: LoadMany<A, T>,
    scopes?: readonly (DependencyScope | undefined)[],
    wave?: ReadWave,
  ): Promise<(T | Error)[]> {
    const run = () =>
      Promise.all(
        batchRead(this, def, args, loadMany, scopes, wave).map((pending) =>
          pending.catch((error: unknown) =>
            error instanceof Error ? error : new Error(String(error)),
          ),
        ),
      );
    return this.sessions.current() ? run() : this.sessions.run(run);
  }
}
