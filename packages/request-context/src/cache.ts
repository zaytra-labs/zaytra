import { snapshotRbacCatalog } from "@zaytra/rbac";
import {
  defineCachedQuery,
  iamTags,
  parseCacheEnvelope,
  DependencyScope,
  uncached,
} from "@zaytra/cache";
import {
  parseResolvedAdminAccessContext,
  type ResolvedAdminAccessContext,
} from "./adminAccessContext.js";
export interface AdminContextCacheArgs {
  tokenHash: string;
  realmId: string;
  clientId: string;
  grantId: string;
  consentId: string | null;
  sub: string;
  sid: string;
  organizationId: string | null;
  projectName: string | null;
}
/**
 * Dependency contract only. The gateway must resolve every presented credential through IAM.
 * A complete dependency set alone cannot guarantee immediate revocation across replicas.
 */
export const adminContextQuery = defineCachedQuery<
  AdminContextCacheArgs & { fingerprint: string; build: string }
>({
  service: "iam",
  name: "admin.context",
  version: 3,
  versionLease: false,
  compatibleHit: (args, value, coverage) => {
    if (
      !coverage.complete ||
      !value ||
      typeof value !== "object" ||
      !("fingerprint" in value) ||
      value.fingerprint !== args.fingerprint ||
      !("context" in value)
    ) {
      return false;
    }
    const context = parseResolvedAdminAccessContext(value.context);
    return (
      matchesContextSelection(args, context) && hasAdminContextDependencies(context, coverage.d)
    );
  },
  scope: "global",
  vary: [],
  tags: (_scope, args) => [
    iamTags.realm(args.realmId),
    iamTags.client(args.clientId),
    iamTags.grant(args.grantId),
    ...(args.consentId ? [iamTags.consent(args.consentId)] : []),
    iamTags.session(args.sid),
    iamTags.user(args.sub),
  ],
  ttlSeconds: 30,
  l1: { maxBytes: 32 * 1024 * 1024 },
  cacheNull: false,
});
export function parseResolvedAdminAccessContextEnvelope(
  value: unknown,
): ResolvedAdminAccessContext {
  const envelope = parseCacheEnvelope<unknown>(value);
  if (
    !("catalogFingerprint" in envelope) ||
    envelope.catalogFingerprint !== snapshotRbacCatalog().fingerprint
  ) {
    throw new Error("IAM and gateway RBAC catalogs differ");
  }
  const result = parseResolvedAdminAccessContext(envelope.result);
  const scope = DependencyScope.current();
  scope?.merge(envelope.cache);
  if (!hasAdminContextDependencies(result, envelope.cache.d)) {
    uncached("missing-context-tag");
  }
  return result;
}

/** Check the producer's dependencies before merging them with those declared by the gateway. */
export function hasAdminContextDependencies(
  result: ResolvedAdminAccessContext,
  versions: readonly [string, string][],
): boolean {
  const tags = new Set(versions.map(([tag]) => tag));
  return (
    tags.has(iamTags.grant(result.grant.id)) &&
    tags.has(iamTags.session(result.sessionId)) &&
    tags.has(iamTags.user(result.user.id)) &&
    (!result.organizationId || tags.has(iamTags.org(result.organizationId))) &&
    (!result.project ||
      (tags.has(iamTags.project(result.project.id)) &&
        tags.has(iamTags.projectName(result.project.name))))
  );
}

export function matchesContextSelection(
  args: AdminContextCacheArgs,
  value: ResolvedAdminAccessContext,
) {
  return (
    value.grant.id === args.grantId &&
    value.user.id === args.sub &&
    value.sessionId === args.sid &&
    (value.project?.name ?? null) === args.projectName &&
    (args.organizationId !== null
      ? args.organizationId === value.organizationId
      : !!value.organizationId === !!args.projectName)
  );
}
