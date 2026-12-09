import { defineCachedQuery, iamTags } from "@zaytra/cache";
export const userById = defineCachedQuery<string>({
  service: "iam",
  name: "user.byId",
  version: 1,
  scope: "global",
  vary: [],
  tags: (_s, id) => [iamTags.user(id)],
  ttlSeconds: 600,
  cacheNull: false,
});
export const sessionValidate = defineCachedQuery<{ uid: string; sid: string }>({
  service: "iam",
  name: "session.validate",
  version: 1,
  scope: "global",
  vary: [],
  tags: (_s, a) => [iamTags.session(a.sid), iamTags.user(a.uid)],
  ttlSeconds: 600,
  cacheNull: false,
});
export const memberQuery = defineCachedQuery<{ organizationId: string; userId: string }>({
  service: "iam",
  name: "org.member",
  version: 1,
  scope: "global",
  vary: [],
  tags: (_s, a) => [iamTags.org(a.organizationId)],
  ttlSeconds: 600,
  cacheNull: false,
});
export const permissionsQuery = defineCachedQuery<{
  organizationId: string;
  userId: string;
  domain: string;
}>({
  service: "iam",
  name: "org.permissions",
  version: 1,
  scope: "global",
  vary: [],
  tags: (_s, a) => [iamTags.org(a.organizationId)],
  ttlSeconds: 600,
  cacheNull: false,
});
export const enforcerQuery = defineCachedQuery<string>({
  service: "iam",
  name: "org.enforcer",
  version: 1,
  scope: "global",
  vary: [],
  tags: (_s, id) => [iamTags.org(id)],
  ttlSeconds: 600,
  localOnly: true,
  cacheNull: false,
});
