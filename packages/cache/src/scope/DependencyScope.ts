import { AsyncLocalStorage } from "node:async_hooks";
import { MAX_CACHE_DEPS, type Dependencies } from "../types.js";
import { safeMetric, type CacheMetricSink } from "../metrics.js";

/**
 * Kind of dependency scope.
 *
 * - `read` is the load scope of a cacheable read (`Cache.get`, `getMany`, `createCachedLoader`):
 *   its data is covered by declared tags;
 * - `declared` is the collecting scope of an operation. Its coverage is declared by nested cacheable reads and `depend` calls; SQL outside
 *   them is not tracked, so a scope without a single version is incomplete (`uncovered`).
 */
export type DependencyScopeKind = "read" | "declared";
export class DependencyScope {
  readonly versions = new Map<string, string>();
  get complete() {
    return this.failure === null && this.versions.size <= this.maxDeps;
  }
  conflict = false;
  /** Transaction reads take precedence over the first ordinary failure. */
  private failure: string | null = null;
  get reason() {
    return this.failure ?? (this.versions.size > this.maxDeps ? "too-many-deps" : null);
  }
  constructor(
    public u = Number.MAX_SAFE_INTEGER,
    private readonly maxDeps = MAX_CACHE_DEPS,
    readonly kind: DependencyScopeKind = "read",
    private readonly metric: CacheMetricSink = safeMetric(),
  ) {}
  /** A new collecting scope: a broker action or the admin context. */
  static collecting(maxDeps = MAX_CACHE_DEPS) {
    return new DependencyScope(Number.MAX_SAFE_INTEGER, maxDeps, "declared");
  }
  merge(value: Dependencies) {
    this.u = Math.min(this.u, value.u);
    if (!value.complete) {
      this.markIncomplete(value.r ?? "incomplete");
    }
    for (const [tag, version] of value.d) {
      if (this.versions.has(tag) && this.versions.get(tag) !== version) {
        this.conflict = true;
        this.markIncomplete("conflict");
        this.metric("cache_dependency_conflict_total", 1);
      } else {
        this.versions.set(tag, version);
      }
    }
  }
  markIncomplete(reason: string) {
    // Even an already incomplete fill must lose request memoization on a transaction read.
    if (reason === "transaction" || this.failure === null) {
      this.failure = reason;
    }
  }
  expireAt(time: number) {
    this.u = Math.min(this.u, time);
  }
  /** In-process hand-off before the final envelope limit. */
  dependencies(): Dependencies {
    return { d: [...this.versions], u: this.u, complete: this.failure === null, r: this.failure };
  }
  envelope(): Dependencies {
    const complete = this.complete && !this.conflict;
    return {
      d: [...this.versions].slice(0, this.maxDeps),
      u: this.u,
      complete,
      r: complete ? null : (this.reason ?? "conflict"),
    };
  }
}

export class DependencyScopes {
  private readonly storage = new AsyncLocalStorage<DependencyScope>();
  current() {
    return this.storage.getStore();
  }
  run<T>(scope: DependencyScope, fn: () => T): T {
    return this.storage.run(scope, fn);
  }
  /** Enters the scope until the end of the current async context (Fastify hooks). */
  enter(scope: DependencyScope) {
    this.storage.enterWith(scope);
    return scope;
  }
  /** Runs fn outside any dependency scope. */
  outside<T>(fn: () => T): T {
    return this.storage.exit(fn);
  }

  uncached(reason: string) {
    this.current()?.markIncomplete(reason);
  }
}
