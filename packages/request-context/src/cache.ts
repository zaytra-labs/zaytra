import { defineCachedQuery, iamTags, parseCacheEnvelope, DependencyScope } from "@zaytra/cache";
import {
  parseResolvedAdminAccessContext,
  type ResolvedAdminAccessContext,
} from "./adminAccessContext.js";
export interface AdminContextCacheArgs {
  tokenHash: string;
  sub: string;
  sid: string;
  organizationId: string | null;
  projectName: string | null;
}
/**
 * Admin context resolved by IAM. The read reproduces IAM data, so its owner is `iam`:
 * session and user tags belong to it and are written by its transactions.
 */
export const adminContextQuery = defineCachedQuery<AdminContextCacheArgs>({
  service: "iam",
  name: "admin.context",
  version: 1,
  scope: "global",
  vary: [],
  tags: (_scope, args) => [iamTags.session(args.sid), iamTags.user(args.sub)],
  ttlSeconds: 30,
  l1: { maxBytes: 32 * 1024 * 1024 },
  cacheNull: false,
});
export function parseResolvedAdminAccessContextEnvelope(
  value: unknown,
): ResolvedAdminAccessContext {
  const envelope = parseCacheEnvelope<unknown>(value);
  const result = parseResolvedAdminAccessContext(envelope.result);
  DependencyScope.current()?.merge(envelope.cache);
  return result;
}
