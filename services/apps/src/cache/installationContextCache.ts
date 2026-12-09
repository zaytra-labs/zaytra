import {
  appsTags,
  Cache,
  defineCachedQuery,
  getCache,
  type CachedQuery,
  type CacheableOptions,
} from "@zaytra/cache";
import type { AppInstallationRecord } from "../control-plane/types.js";

/**
 * Installation data an execution context is built from: the installation row and its granted
 * scopes as one record, so a warm context costs no SQL. Secrets never enter this record.
 */
export type AppInstallationContextRecord = Readonly<
  Pick<
    AppInstallationRecord,
    | "id"
    | "appCode"
    | "organizationId"
    | "projectId"
    | "status"
    | "installedVersion"
    | "targetVersion"
    | "configuration"
  > & { readonly grantedScopes: readonly string[] }
>;

export const projectAppTagId = (projectId: string, appCode: string) => `${projectId}:${appCode}`;

/** Tags every write of an installation row or of its scopes touches. */
export function installationTags(
  installation: Pick<AppInstallationRecord, "id" | "projectId" | "appCode">,
): readonly string[] {
  return [
    appsTags.installation(installation.id),
    appsTags.projectApp(projectAppTagId(installation.projectId, installation.appCode)),
  ];
}

/**
 * Entries are process-local (`localOnly`): App configuration is not copied to Redis. L1 accounts
 * an entry by its encoded size (`max_entry_bytes` only when it cannot be encoded), so the budget
 * is in bytes: 32 MiB per query holds tens of thousands of typical installation records.
 */
const LOCAL_ENTRY_BUDGET = { maxBytes: 32 * 1024 * 1024 };

/*
 * Both queries are reference reads (`workflowRead: "cached"`): every step of an App workflow and
 * every host call made from it resolves the installation context through the cache. Lifecycle
 * operations still read the database (`cache: "no-store"`).
 */
export const installationContextById = defineCachedQuery<string>({
  service: "apps",
  name: "installation.context",
  version: 1,
  scope: "global",
  vary: [],
  tags: (_scope, installationId) => [appsTags.installation(installationId)],
  ttlSeconds: 300,
  cacheNull: false,
  localOnly: true,
  l1: LOCAL_ENTRY_BUDGET,
  workflowRead: "cached",
});

export const installationContextByProjectApp = defineCachedQuery<{
  readonly projectId: string;
  readonly appCode: string;
}>({
  service: "apps",
  name: "installation.byProjectApp",
  version: 1,
  scope: "global",
  vary: [],
  tags: (_scope, args) => [appsTags.projectApp(projectAppTagId(args.projectId, args.appCode))],
  ttlSeconds: 300,
  cacheNull: false,
  localOnly: true,
  l1: LOCAL_ENTRY_BUDGET,
  workflowRead: "cached",
});

export function toInstallationContextRecord(
  installation: AppInstallationRecord,
  grantedScopes: readonly string[],
): AppInstallationContextRecord {
  return Object.freeze({
    id: installation.id,
    appCode: installation.appCode,
    organizationId: installation.organizationId,
    projectId: installation.projectId,
    status: installation.status,
    installedVersion: installation.installedVersion,
    targetVersion: installation.targetVersion,
    configuration: Object.freeze({ ...installation.configuration }),
    grantedScopes: Object.freeze([...grantedScopes]),
  });
}

export type AppInstallationCacheMode = "off" | "on";

/**
 * Rollout switch of the installation cache, independent of the global `cache.mode`. `on`
 * (default) answers from the cache; `off` always answers from the database. The effective mode
 * never exceeds the global one.
 */
export function installationCacheMode(): AppInstallationCacheMode {
  const value = process.env.APPS_INSTALLATION_CACHE_MODE ?? "on";
  if (value === "off" || value === "on") {
    return value;
  }
  throw new Error(`APPS_INSTALLATION_CACHE_MODE: unsupported value "${value}"`);
}

/**
 * Reads an installation context through the cache under the rollout switch. A read inside the
 * repository transaction, an explicit `no-store` and `Cache.noStore` stay live; a workflow reads
 * through the cache, as the definitions declare.
 */
export async function readInstallationContext<A>(
  definition: CachedQuery<A>,
  args: A,
  load: () => Promise<AppInstallationContextRecord | null>,
  options: CacheableOptions & { readonly inTransaction: boolean },
): Promise<AppInstallationContextRecord | null> {
  const cache = getCache();
  if (options.inTransaction) {
    return cache.uncached(definition, "transaction", load);
  }
  if (options.cache === "no-store") {
    return cache.live(definition, args, load);
  }
  const mode = installationCacheMode();
  if (mode === "off" || cache.options.mode === "off" || Cache.liveReason(definition) !== null) {
    return load();
  }
  return cache.get(definition, args, load);
}
