import { performance } from "node:perf_hooks";
import { LRUCache } from "lru-cache";
import { safeMetric, type CacheMetricSink } from "../metrics.js";
import { compareVersions, maxVersion } from "../types.js";

/** Journal channel state (`LISTEN/NOTIFY` and tick): the lease rule depends on it. */
export type VersionChannelState = "alive" | "degraded" | "dead";

export interface VersionLeaseOptions {
  /** Max version age with a live channel: a safeguard against a delivery defect. */
  readonly aliveMaxAgeMs: number;
  /** Max version age with a `degraded` or `dead` channel. */
  readonly deadLeaseMs: number;
  readonly maxTags: number;
  /** How long to wait for a journal row explaining a divergence after an entry expires. */
  readonly driftGraceMs: number;
}

interface LeaseEntry {
  version: string;
  /**
   * Moment the tag was read from the database (monotonic clock); a raise by the journal does not
   * move it.
   */
  readAt: number;
  /** End of the period with a live channel: `readAt` + max age with ±10 % jitter. */
  expiresAt: number;
}

interface InflightTag {
  count: number;
  /** The largest version that the journal or an own change brought during the read. */
  raised?: string;
}

/**
 * Reading versions from the database: registered before `SELECT`, finished by `end` or `release`.
 */
export interface LeaseRead {
  readonly generation: number;
  readonly tags: readonly string[];
  released: boolean;
}

/**
 * Lease of tag versions in the process (between the `CacheSession` snapshot and
 * `cache.tag_versions`).
 *
 * A version enters the lease only by a database read; the `cache.tag_changes` journal and an own
 * change (`applyOwn`) only raise versions of already known tags to the largest value. A version's
 * lifetime depends on the channel state: with a live channel it is `aliveMaxAgeMs` from the
 * database read, otherwise `deadLeaseMs`.
 *
 * In-flight reads: the response of a `SELECT` sent before a change was committed and returned after
 * the journal brought a new version does not lower it: the journal also raises the in-flight reads
 * table. The lease generation increases on cleanup (idleness, epoch change): a read response and
 * versions of an own change started in a previous generation are not put into the lease.
 */
export class VersionLease {
  private gen = 0;
  private readonly entries: LRUCache<string, LeaseEntry>;
  private readonly inflight = new Map<string, InflightTag>();
  /**
   * Tags whose database version after an entry expired turned out to be greater than the recorded
   * one.
   */
  private readonly drifting = new Map<string, { version: string; deadline: number }>();
  /** Channel state; without a channel it is `dead`. */
  state: () => VersionChannelState = () => "dead";

  constructor(
    readonly options: VersionLeaseOptions,
    private readonly metric: CacheMetricSink = safeMetric(),
  ) {
    this.entries = new LRUCache<string, LeaseEntry>({
      max: Math.max(1, options.maxTags),
      dispose: (_entry, _tag, reason) => {
        if (reason === "evict") {
          this.metric("cache_version_lease_evictions_total", 1);
        }
      },
    });
  }

  /** Monotonic lease clock: changing the system time neither extends nor resets the age. */
  now(): number {
    return performance.now();
  }

  get generation(): number {
    return this.gen;
  }

  get size(): number {
    return this.entries.size;
  }

  /**
   * Version for the request according to the lease rule; `undefined` means read from the database.
   */
  get(tag: string, now = this.now()): string | undefined {
    const entry = this.entries.get(tag);
    if (!entry) {
      this.metric("cache_version_lease_total", 1, { result: "miss" });
      return undefined;
    }
    const valid =
      this.state() === "alive"
        ? now < entry.expiresAt
        : now - entry.readAt < this.options.deadLeaseMs;
    if (!valid) {
      this.metric("cache_version_lease_total", 1, { result: "stale" });
      return undefined;
    }
    this.metric("cache_version_lease_total", 1, { result: "hit" });
    this.metric("cache_version_lease_age_seconds", Math.max(0, now - entry.readAt) / 1000);
    return entry.version;
  }

  /** Registers the tags of a database read before sending `SELECT`. */
  begin(tags: readonly string[]): LeaseRead {
    const unique = [...new Set(tags)];
    for (const tag of unique) {
      const current = this.inflight.get(tag);
      if (current) {
        current.count++;
      } else {
        this.inflight.set(tag, { count: 1 });
      }
    }
    return { generation: this.gen, tags: unique, released: false };
  }

  /**
   * Read response: the lease receives `max(response, journal version during the read, current
   * entry)`. Returns versions for the request: the same largest value, and in a previous generation
   * the response as is.
   */
  end(read: LeaseRead, versions: readonly (readonly [string, string])[], now = this.now()) {
    const result: [string, string][] = [];
    for (const [tag, version] of versions) {
      if (read.generation !== this.gen) {
        result.push([tag, version]);
        continue;
      }
      const entry = this.entries.peek(tag);
      if (
        entry &&
        this.state() === "alive" &&
        now >= entry.expiresAt &&
        compareVersions(version, entry.version) > 0
      ) {
        this.drifting.set(tag, { version, deadline: now + this.options.driftGraceMs });
      }
      const best = maxVersion(maxVersion(version, this.inflight.get(tag)?.raised), entry?.version);
      this.entries.set(tag, { version: best, readAt: now, expiresAt: now + this.aliveAge() });
      result.push([tag, best]);
    }
    this.release(read);
    return result;
  }

  /** Removes the read registration (error or after `end`); a repeated call does nothing. */
  release(read: LeaseRead) {
    if (read.released) {
      return;
    }
    read.released = true;
    for (const tag of read.tags) {
      const current = this.inflight.get(tag);
      if (current && --current.count <= 0) {
        this.inflight.delete(tag);
      }
    }
  }

  /**
   * Journal rows: raise a tag's version in the lease and in the in-flight reads table. A tag
   * outside the lease and outside reads is dropped: the lease is not filled with tags the process
   * has not read.
   */
  applyJournal(versions: readonly (readonly [string, string])[]) {
    for (const [tag, version] of versions) {
      this.raise(tag, version);
      const drift = this.drifting.get(tag);
      if (drift && compareVersions(version, drift.version) >= 0) {
        this.drifting.delete(tag);
      }
    }
  }

  /**
   * Versions of an own change after commit. The rule is the same as for the journal; versions of a
   * change whose bump was started in a previous generation are dropped.
   */
  applyOwn(versions: readonly (readonly [string, string])[], generation: number) {
    if (generation !== this.gen) {
      return;
    }
    for (const [tag, version] of versions) {
      this.raise(tag, version);
    }
  }

  /**
   * Divergences that the journal did not explain within `driftGraceMs`: the journal or the lease
   * missed a change.
   */
  checkDrift(now = this.now()) {
    for (const [tag, drift] of this.drifting) {
      if (now >= drift.deadline) {
        this.drifting.delete(tag);
        this.metric("cache_versions_lease_drift_total", 1);
      }
    }
  }

  /** Lease cleanup (idleness, epoch change): a new generation. */
  clear() {
    this.gen++;
    this.entries.clear();
    this.drifting.clear();
    for (const tag of this.inflight.values()) {
      tag.raised = undefined;
    }
  }

  private raise(tag: string, version: string) {
    const entry = this.entries.peek(tag);
    if (entry) {
      entry.version = maxVersion(entry.version, version);
    }
    const inflight = this.inflight.get(tag);
    if (inflight) {
      const raised = maxVersion(version, inflight.raised);
      if (inflight.raised !== raised) {
        this.metric("cache_versions_inflight_raised_total", 1);
      }
      inflight.raised = raised;
    }
  }

  private aliveAge() {
    return this.options.aliveMaxAgeMs * (0.9 + Math.random() * 0.2);
  }
}
