import { DependencyScope, type DependencyScopes } from "./scope/DependencyScope.js";
import { MAX_CACHE_DEPS, type Dependencies } from "./types.js";
export interface CacheEnvelope<T> {
  result: T;
  cache: Dependencies;
}
export function parseDependencies(value: unknown): Dependencies {
  const c = value as Dependencies;
  if (
    !c ||
    typeof c !== "object" ||
    !Array.isArray(c.d) ||
    c.d.length > MAX_CACHE_DEPS ||
    !Number.isFinite(c.u) ||
    typeof c.complete !== "boolean" ||
    (c.r !== undefined && c.r !== null && typeof c.r !== "string") ||
    c.d.some(
      (pair) =>
        !Array.isArray(pair) || pair.length !== 2 || pair.some((v) => typeof v !== "string"),
    )
  ) {
    throw new Error("CACHE_INVALID_ENVELOPE");
  }
  return c;
}
export function parseCacheEnvelope<T>(value: unknown): CacheEnvelope<T> {
  const e = value as CacheEnvelope<T>;
  if (!e || typeof e !== "object") {
    throw new Error("CACHE_INVALID_ENVELOPE");
  }
  parseDependencies(e.cache);
  return e;
}
/**
 * Runs an action in a collecting scope and returns the envelope. Coverage is declared by cacheable
 * reads and `depend` calls inside the action: a scope without a single version is incomplete
 * (`uncovered`), because SQL outside a cacheable read is not tracked. An incomplete read, an
 * envelope without completeness, or exceeding the dependency limit also make the envelope
 * incomplete.
 */
export async function captureCacheEnvelope<T>(
  { dependencies }: { dependencies: DependencyScopes },
  fn: () => Promise<T>,
): Promise<CacheEnvelope<T>> {
  const scope = DependencyScope.collecting();
  const result = await dependencies.run(scope, fn);
  if (!scope.versions.size) {
    scope.markIncomplete("uncovered");
  }
  return { result, cache: scope.envelope() };
}
export function consumeCacheEnvelope<T>(
  { dependencies }: { dependencies: DependencyScopes },
  value: unknown,
): T {
  if (!value || typeof value !== "object" || !("cache" in value)) {
    dependencies.current()?.markIncomplete("missing-envelope");
    return value as T;
  }
  const envelope = parseCacheEnvelope<T>(value);
  dependencies.current()?.merge(envelope.cache);
  return envelope.result;
}
