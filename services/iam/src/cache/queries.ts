import type {
  ProjectReadScope,
  ProjectRelayInput,
} from "../repositories/project/ProjectRepository.js";

import { defineCachedQuery, iamTags } from "@zaytra/cache";
export const userById = defineCachedQuery<string>({
  service: "iam",
  name: "user.byId",
  version: 1,
  versionLease: false,
  scope: "global",
  vary: [],
  tags: (_s, id) => [iamTags.user(id)],
  ttlSeconds: 600,
  cacheNull: false,
});
export const memberQuery = defineCachedQuery<{ organizationId: string; userId: string }>({
  service: "iam",
  name: "org.member",
  version: 1,
  versionLease: false,
  scope: "global",
  vary: [],
  tags: (_s, a) => [iamTags.org(a.organizationId)],
  ttlSeconds: 600,
  cacheNull: false,
});
export interface ContextSelection {
  organizationId: string;
  userId: string;
  project?: { id: string; name: string };
}

export const contextSelection = defineCachedQuery<ContextSelection>({
  service: "iam",
  name: "context.selection",
  version: 1,
  scope: "global",
  vary: [],
  tags: (_s, a) => [
    iamTags.org(a.organizationId),
    iamTags.user(a.userId),
    ...(a.project ? [iamTags.project(a.project.id), iamTags.projectName(a.project.name)] : []),
  ],
  ttlSeconds: 30,
  versionLease: false,
  cacheNull: false,
});

export const projectByName = defineCachedQuery<string>({
  service: "iam",
  name: "project.byName",
  version: 2,
  versionLease: false,
  scope: "global",
  vary: [],
  tags: (_s, name) => [iamTags.projectName(name), iamTags.instance("settings")],
  ttlSeconds: 600,
  cacheNull: false,
});
export const projectById = defineCachedQuery<{ id: string; organizationId: string }>({
  service: "iam",
  name: "project.byId",
  version: 2,
  versionLease: false,
  scope: "global",
  vary: [],
  tags: (_s, a) => [iamTags.project(a.id), iamTags.org(a.organizationId)],
  ttlSeconds: 600,
  cacheNull: true,
});
export const projectConnection = defineCachedQuery<{
  organizationId: string;
  scope: ProjectReadScope;
  args: ProjectRelayInput;
}>({
  service: "iam",
  name: "project.connection",
  version: 2,
  versionLease: false,
  scope: "global",
  vary: [],
  tags: (_s, a) => [
    iamTags.organizationProjects(a.organizationId),
    iamTags.org(a.organizationId),
    iamTags.instance("settings"),
  ],
  ttlSeconds: 600,
  cacheNull: false,
});
