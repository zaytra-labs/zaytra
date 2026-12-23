import { encodeGlobalIdByType, GlobalIdEntity, parseGlobalId } from "@zaytra/graphql-global-id";
import { randomUUID } from "node:crypto";
import {
  CurrentProjectDocument,
  ProjectCreateDocument,
  ProjectProfileDocument,
  ProjectStatus,
  ProjectUpdateDocument,
} from "../../../../../codegen/graphql.js";
import { query } from "../../../../../fixtures/database.js";
import { graphql, graphqlResponse } from "../../../../../fixtures/graphql.js";
import { session } from "../../../../../fixtures/session.js";
import { expect, zaytraTest } from "../../../../../fixtures/testing.js";

zaytraTest(
  {
    sc: ["SC-a3j8", "SC-p9c5", "SC-y6b3", "SC-r5c1"],
    surface: "Query.currentProject",
    aspect: "happy-path",
    title: "only a selection yields a project, with its stored identity and relations",
  },
  async ({ request, endpoints }) => {
    const { headers, organizationId, project, suffix } = await session(request, endpoints);
    const input = {
      organizationId,
      name: `sibling-${suffix}`,
      displayName: "Sibling",
      status: ProjectStatus.Inactive,
    };
    const { projectCreate } = await graphql(
      request,
      endpoints.gateway,
      ProjectCreateDocument,
      { input },
      headers,
    );
    expect(projectCreate.userErrors).toEqual([]);
    const read = async (scope: Record<string, string>) =>
      (await graphql(request, endpoints.gateway, ProjectProfileDocument, {}, scope)).currentProject;

    const unselected = {
      authorization: headers.authorization,
      "x-organization-id": organizationId,
    };
    expect(await read(unselected), "no project is chosen by default").toBeNull();
    for (const { name, status } of [
      { name: project.name, status: ProjectStatus.Active },
      { name: input.name, status: ProjectStatus.Inactive },
    ]) {
      const [stored] = await query(
        endpoints.databases.business,
        `SELECT id,organization_id,name,display_name,created_at,updated_at
         FROM iam.project WHERE name=$1`,
        [name],
      );
      const current = await read({ ...unselected, "x-project-name": name });
      expect(current).toMatchObject({
        id: encodeGlobalIdByType(stored.id, GlobalIdEntity.Project),
        name: stored.name,
        displayName: stored.display_name,
        status,
        organization: { id: organizationId, name: `migration-${suffix}` },
        membership: { domain: `project:${stored.id}` },
      });
      expect(parseGlobalId(current!.organization!.id).id).toBe(stored.organization_id);
      expect(new Date(current!.createdAt)).toEqual(stored.created_at);
      expect(new Date(current!.updatedAt)).toEqual(stored.updated_at);
    }
  },
);

zaytraTest(
  {
    sc: "SC-q5n9",
    surfaces: ["Query.currentProject", "Mutation.projectUpdate"],
    aspect: "tenant-isolation",
    title: "the ID of a foreign project answers exactly as an ID that does not exist",
  },
  async ({ request, endpoints }) => {
    const owner = await session(request, endpoints);
    const foreign = await session(request, endpoints);
    const missing = encodeGlobalIdByType(randomUUID(), GlobalIdEntity.Project);
    const identity = { name: `taken-${owner.suffix}`, displayName: "Taken over" };
    const update = async (projectId: string) =>
      (
        await graphql(
          request,
          endpoints.gateway,
          ProjectUpdateDocument,
          { projectId, operations: { identity } },
          owner.headers,
        )
      ).projectUpdate;
    const select = async (projectId: string) => {
      const { status, body } = await graphqlResponse(
        request,
        endpoints.gateway,
        CurrentProjectDocument,
        {},
        { ...owner.headers, "x-project-id": projectId },
      );
      expect(body?.data ?? null).toBeNull();
      return { status, code: body?.errors?.[0]?.extensions?.code };
    };
    const refused = await update(foreign.project.id);
    expect(refused).toMatchObject({ project: null, userErrors: [{ code: "NOT_FOUND" }] });
    expect(refused).toEqual(await update(missing));
    const selected = await select(foreign.project.id);
    expect(selected).toEqual({ status: 403, code: "ADMIN_CONTEXT_SCOPE_INVALID" });
    expect(selected).toEqual(await select(missing));

    for (const { headers, project } of [owner, foreign]) {
      const { currentProject } = await graphql(
        request,
        endpoints.gateway,
        CurrentProjectDocument,
        {},
        headers,
      );
      expect(currentProject).toMatchObject(project);
    }
  },
);
