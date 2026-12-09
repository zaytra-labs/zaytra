import { defineCachedQuery, projectTags } from "@zaytra/cache";
import type {
  ProjectConnectionScope,
  ProjectRelayInput,
} from "../repositories/project/ProjectRepository.js";
import { projectListTags } from "./tags.js";
export const projectByName = defineCachedQuery<string>({
  service: "project",
  name: "project.byName",
  version: 1,
  scope: "global",
  vary: [],
  tags: (_s, name) => [projectTags.projectName(name)],
  ttlSeconds: 600,
  cacheNull: true,
});
/**
 * A project with locales. A reference read: in a workflow (`project.getProjectById` from steps of
 * notifications and other services) it also goes through the cache.
 */
export const projectById = defineCachedQuery<{ id: string; organizationId?: string }>({
  service: "project",
  name: "project.byId",
  version: 1,
  scope: "global",
  vary: [],
  tags: (_s, a) => [projectTags.project(a.id)],
  ttlSeconds: 600,
  cacheNull: true,
  workflowRead: "cached",
});
/**
 * A page of an organization's projects for admin: cursors, `pageInfo` and `totalCount`. The set is
 * changed only by creating and deleting a project, both touch `project:organizationProjects:{org}`;
 * the page nodes are read via `project.byId`.
 */
export const projectConnection = defineCachedQuery<{
  organizationId: string;
  scope: ProjectConnectionScope;
  args: ProjectRelayInput;
}>({
  service: "project",
  name: "project.connection",
  version: 1,
  scope: "global",
  vary: [],
  tags: (_s, a) => [projectListTags.organizationProjects(a.organizationId)],
  ttlSeconds: 600,
  cacheNull: false,
});
