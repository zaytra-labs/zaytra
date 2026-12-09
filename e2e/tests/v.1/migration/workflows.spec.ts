import { test, expect } from "../../../fixtures/api.js";
import { session } from "../../../fixtures/session.js";
import { graphql } from "../../../fixtures/graphql.js";
import { query } from "../../../fixtures/database.js";
import { ProjectUpdateDocument } from "../../../codegen/graphql.js";

test("SC-v5c9 foreign tenant hides the project; update by the owner keeps the queue and partition", async ({
  request,
  endpoints,
}) => {
  const owner = await session(request, endpoints.gateway);
  const outsider = await session(request, endpoints.gateway);
  const variables = {
    projectId: owner.project.id,
    operations: { defaults: { timezone: "Europe/Kyiv" } },
  };
  const before = await query(
    endpoints.databases.zaytra_dbos,
    "SELECT count(*)::int AS n FROM dbos.workflow_status WHERE attributes->>'zaytraOperation' = 'project.projectUpdate'",
  );
  const denied = await graphql(
    request,
    endpoints.gateway,
    ProjectUpdateDocument,
    variables,
    outsider.headers,
  );
  expect(denied.projectMutation.projectUpdate.project).toBeNull();
  expect(denied.projectMutation.projectUpdate.userErrors).toEqual([
    expect.objectContaining({ code: "NOT_FOUND" }),
  ]);
  expect(
    await query(
      endpoints.databases.zaytra_dbos,
      "SELECT count(*)::int AS n FROM dbos.workflow_status WHERE attributes->>'zaytraOperation' = 'project.projectUpdate'",
    ),
  ).toEqual(before);
  const accepted = await graphql(
    request,
    endpoints.gateway,
    ProjectUpdateDocument,
    variables,
    owner.headers,
  );
  expect(accepted.projectMutation.projectUpdate.userErrors).toEqual([]);
  expect(accepted.projectMutation.projectUpdate.project).toMatchObject({
    id: owner.project.id,
    timezone: "Europe/Kyiv",
  });
  const rows = await query(
    endpoints.databases.zaytra_dbos,
    "SELECT name, queue_name, queue_partition_key, application_name, status, attributes->>'zaytraProjectId' AS project_id FROM dbos.workflow_status WHERE attributes->>'zaytraOperation' = 'project.projectUpdate'",
  );
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({ queue_name: "aggregate_mutations", status: "SUCCESS" });
  expect(rows[0].project_id).toBeTruthy();
  expect(rows[0].queue_partition_key).toBe(
    JSON.stringify(["project", `${rows[0].project_id}:project:${rows[0].project_id}`]),
  );
  expect(rows[0].application_name).toMatch(/--(background|monolith)$/);
});

test("Workflow admission: actor in input does not replace the trusted admin context", async ({
  request,
  endpoints,
}) => {
  const owner = await session(request, endpoints.gateway);
  const resolved = await request.post(`${endpoints.iam}/internal/admin-context/resolve`, {
    headers: { authorization: `Bearer ${endpoints.resolverToken}` },
    data: {
      accessToken: owner.token,
      organizationId: owner.organizationId,
      projectName: owner.project.name,
      requestId: owner.suffix,
    },
  });
  expect(resolved.status()).toBe(200);
  const scope = (await resolved.json()).result;
  const before = await query(
    endpoints.databases.zaytra_dbos,
    "SELECT count(*)::int AS n FROM dbos.workflow_status WHERE attributes->>'zaytraOperation' = 'project.projectUpdate'",
  );
  const response = await request.post(`${endpoints.proxy}/__test/workflows/run`, {
    data: {
      workflow: "project.projectUpdate",
      idempotencyKey: owner.suffix,
      params: {
        projectId: scope.project.id,
        operations: [
          {
            type: "defaultsUpdate",
            params: { timezone: "Europe/Kyiv" },
            meta: { fieldPrefix: ["operations", "defaults"] },
          },
        ],
        context: {
          organizationId: scope.organizationId,
          projectId: scope.project.id,
          userId: scope.user.id,
          locale: "en",
          requestId: owner.suffix,
        },
      },
    },
  });
  expect(response.status(), await response.text()).toBe(500);
  expect((await response.json()).error).toEqual({
    code: "ACTION_PROXY_ERROR",
    name: "AuthorizationError",
    message: "Access denied: workflow:run",
  });
  expect(
    await query(
      endpoints.databases.zaytra_dbos,
      "SELECT count(*)::int AS n FROM dbos.workflow_status WHERE attributes->>'zaytraOperation' = 'project.projectUpdate'",
    ),
  ).toEqual(before);
});
