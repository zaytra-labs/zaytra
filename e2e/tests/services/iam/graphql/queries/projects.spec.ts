import { randomUUID } from "node:crypto";
import {
  AliasedProjectPageDocument,
  ProjectCreateDocument,
  ProjectDeleteDocument,
  ProjectPageDocument,
  type ProjectPageQueryVariables,
  ProjectsDocument,
} from "../../../../../codegen/graphql.js";
import { query } from "../../../../../fixtures/database.js";
import { graphql, graphqlResponse } from "../../../../../fixtures/graphql.js";
import { session } from "../../../../../fixtures/session.js";
import { expect, zaytraTest } from "../../../../../fixtures/testing.js";
import { projectState } from "../../../../../fixtures/project.js";

zaytraTest(
  {
    sc: ["SC-c8m4", "SC-n4t7", "SC-z7c2"],
    surface: "Query.projects",
    aspect: "happy-path",
    title: "project pages keep their order and boundaries in both directions",
  },
  async ({ request, endpoints }) => {
    const { headers, organizationId, project, suffix } = await session(request, endpoints);
    const ids = [project.id];
    for (let i = 1; i < 5; i++) {
      const input = { organizationId, name: `next-${i}-${suffix}`, displayName: `Project ${i}` };
      const { projectCreate } = await graphql(
        request,
        endpoints.gateway,
        ProjectCreateDocument,
        { input },
        headers,
      );
      expect(projectCreate.userErrors).toEqual([]);
      ids.push(projectCreate.project!.id);
    }
    const page = async (
      args: Omit<ProjectPageQueryVariables, "organizationId">,
      start: number,
      end: number,
    ) => {
      const { projects } = await graphql(
        request,
        endpoints.gateway,
        ProjectPageDocument,
        { organizationId, ...args },
        headers,
      );
      expect(projects.totalCount).toBe(5);
      expect(projects.edges.map(({ node }) => node.id)).toEqual(ids.slice(start, end));
      expect(projects.pageInfo).toEqual({
        hasPreviousPage: start > 0,
        hasNextPage: end < ids.length,
        startCursor: projects.edges[0].cursor,
        endCursor: projects.edges.at(-1)!.cursor,
      });
      return projects.pageInfo;
    };
    const first = await page({ first: 2 }, 0, 2);
    const next = await page({ first: 2, after: first.endCursor }, 2, 4);
    await page({ first: 2, after: next.endCursor }, 4, 5);
    const last = await page({ last: 2 }, 3, 5);
    const previous = await page({ last: 2, before: last.startCursor }, 1, 3);
    await page({ last: 2, before: previous.startCursor }, 0, 1);
  },
);

zaytraTest(
  {
    sc: ["SC-d2m8", "SC-g9p2", "SC-x8q6", "SC-m5p8"],
    surface: "Query.projects",
    aspect: "validation",
    title: "invalid pagination and foreign cursors fail before reading a page",
  },
  async ({ request, endpoints }) => {
    const owner = await session(request, endpoints);
    const other = await session(request, endpoints);
    const { organizationId, headers } = owner;
    const otherPage = await graphql(
      request,
      endpoints.gateway,
      ProjectPageDocument,
      { organizationId: other.organizationId, first: 1 },
      other.headers,
    );
    const cursor = otherPage.projects.edges[0].cursor;
    for (const args of [
      {},
      { first: null, last: null },
      { first: 0 },
      { last: -1 },
      { first: 101 },
      { first: 1, last: 1 },
      { first: 1, before: cursor },
      { last: 1, after: cursor },
      { first: 1, after: "broken" },
      { first: 1, after: cursor },
      { organizationId: "broken", first: 0 },
      { organizationId: "broken", last: 1, before: "broken" },
    ]) {
      const response = (
        await graphqlResponse(
          request,
          endpoints.gateway,
          ProjectPageDocument,
          { organizationId, ...args },
          headers,
        )
      ).response;
      const body = await response.json();
      expect(body.errors).toMatchObject([
        { extensions: { code: "BAD_USER_INPUT" }, path: ["projects"] },
      ]);
      expect(body.data?.projects).toBeUndefined();
    }
  },
);

zaytraTest(
  {
    sc: ["SC-t2c6", "SC-u4r6", "SC-z2f6", "SC-y3r6", "SC-v2k7"],
    surface: "Query.projects",
    aspect: "tenant-isolation",
    title: "project and organization grants scope the list before pagination",
  },
  async ({ request, endpoints }) => {
    const [owner, viewer, reader] = await Promise.all(
      Array.from({ length: 3 }, () => session(request, endpoints)),
    );
    const { organizationId } = owner;
    const sibling = (
      await graphql(
        request,
        endpoints.gateway,
        ProjectCreateDocument,
        {
          input: { organizationId, name: `sibling-${owner.suffix}`, displayName: "Sibling" },
        },
        owner.headers,
      )
    ).projectCreate.project!;
    const { business } = endpoints.databases;
    const { id, organization_id: org } = await projectState(business, owner.project.name);
    const memberId = async (name: string) => {
      const [{ user_id }] = await query(
        business,
        `SELECT m.user_id FROM iam.organization_member m JOIN iam.project p
   ON p.organization_id=m.organization_id WHERE p.name=$1 AND m.is_owner`,
        [name],
      );
      await query(
        business,
        "INSERT INTO iam.organization_member(organization_id,user_id) VALUES($1,$2)",
        [org, user_id],
      );
      return user_id;
    };
    const [viewerId, readerId] = await Promise.all([
      memberId(viewer.project.name),
      memberId(reader.project.name),
    ]);
    await query(
      business,
      `INSERT INTO iam.user_role(organization_id,user_id,domain,role_id)
    SELECT organization_id,$2,domain,id FROM iam.role WHERE organization_id=$1 AND domain=$3 AND name='viewer'`,
      [org, viewerId, `project:${id}`],
    );
    const [role] = await query(
      business,
      `INSERT INTO iam.role(organization_id,domain,name,display_name)
   VALUES($1,'org','project-reader','Project reader') RETURNING id`,
      [org],
    );
    await query(
      business,
      `INSERT INTO iam.role_permission(organization_id,role_id,resource,action)
    VALUES($1,$2,'org.projects','read')`,
      [org, role.id],
    );
    await query(
      business,
      `INSERT INTO iam.user_role(organization_id,user_id,domain,role_id)
    VALUES($1,$2,'org',$3)`,
      [org, readerId, role.id],
    );
    const projects = async (actor: typeof owner, selected: string) => {
      const result = await graphql(
        request,
        endpoints.gateway,
        ProjectsDocument,
        { organizationId },
        {
          ...owner.headers,
          authorization: actor.headers.authorization,
          "x-project-name": selected,
        },
      );
      return result.projects;
    };
    expect(await projects(viewer, owner.project.name)).toEqual({
      totalCount: 1,
      edges: [{ node: owner.project }],
    });
    expect(await projects(viewer, sibling.name)).toEqual({ totalCount: 0, edges: [] });
    const viewerHeaders = { ...owner.headers, authorization: viewer.headers.authorization };
    const viewerPage = await graphql(
      request,
      endpoints.gateway,
      ProjectPageDocument,
      { organizationId, first: 1 },
      viewerHeaders,
    );
    const response = (
      await graphqlResponse(
        request,
        endpoints.gateway,
        AliasedProjectPageDocument,
        {
          organizationId,
          first: 1,
          after: viewerPage.projects.pageInfo.endCursor,
        },
        { ...viewerHeaders, "x-project-name": sibling.name },
      )
    ).response;
    const body = await response.json();
    expect(body.errors).toMatchObject([{ extensions: { code: "BAD_USER_INPUT" }, path: ["list"] }]);
    expect(body.data?.list).toBeUndefined();
    expect(await projects(reader, owner.project.name)).toEqual({
      totalCount: 2,
      edges: [{ node: owner.project }, { node: sibling }],
    });
    const removed = await graphql(
      request,
      endpoints.gateway,
      ProjectDeleteDocument,
      { projectId: sibling.id, commandKey: randomUUID() },
      owner.headers,
    );
    expect(removed.projectDelete.userErrors).toEqual([]);
    expect(await projects(viewer, owner.project.name)).toEqual({
      totalCount: 1,
      edges: [{ node: owner.project }],
    });
    expect(await projects(reader, owner.project.name)).toEqual({
      totalCount: 1,
      edges: [{ node: owner.project }],
    });
  },
);
