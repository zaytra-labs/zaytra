import { defineCacheTags } from "@zaytra/cache";

/**
 * Project tags that only project itself declares and reads. Project tags needed by other
 * services (`project`, `projectName`) are `projectTags` from `@zaytra/cache`.
 *
 * - `organizationProjects:{orgId}` is the set of an organization's projects: project creation and
 *   deletion.
 */
export const projectListTags = defineCacheTags("project", ["organizationProjects"]);
