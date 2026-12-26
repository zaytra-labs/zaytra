import { query } from "../../fixtures/database.js";
import { session } from "../../fixtures/session.js";
import { expect, zaytraTest } from "../../fixtures/testing.js";

zaytraTest(
  {
    sc: "SC-j5c2",
    aspect: "auth-forbidden",
    title: "Workflow admission: actor in input does not replace the trusted admin context",
  },
  async ({ request, endpoints }) => {
    const owner = await session(request, endpoints);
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
      "SELECT count(*)::int AS n FROM dbos.workflow_status WHERE attributes->>'zaytraOperation' = 'iam.projectUpdate'",
    );
    const response = await request.post(`${endpoints.proxy}/__test/workflows/run`, {
      data: {
        workflow: "iam.projectUpdate",
        idempotencyKey: owner.suffix,
        params: {
          projectId: scope.project.id,
          organizationId: scope.organizationId,
          userId: scope.user.id,
          identity: { name: owner.project.name, displayName: "Updated project" },
        },
      },
    });
    expect(response.status(), await response.text()).toBe(500);
    expect((await response.json()).error).toEqual({
      code: "ACTION_PROXY_ERROR",
      name: "AuthorizationError",
      message: "Access denied: workflow:run: Verified workflow authorization is required",
    });
    expect(
      await query(
        endpoints.databases.zaytra_dbos,
        "SELECT count(*)::int AS n FROM dbos.workflow_status WHERE attributes->>'zaytraOperation' = 'iam.projectUpdate'",
      ),
    ).toEqual(before);
  },
);

zaytraTest(
  {
    sc: ["SC-zx33", "SC-ou50"],
    aspect: "auth-forbidden",
    title: "the broker cannot start any retired IAM workflow",
  },
  async ({ request, endpoints }) => {
    const names = [
      "assignRole",
      "createRoles",
      "organizationFieldsUpdate",
      "ownershipTransfer",
      "memberInvite",
      "memberRemove",
      "memberRoleChange",
      "memberAccessRemove",
      "roleCreate",
      "roleUpdate",
      "roleDelete",
    ].map((name) => "iam." + name);
    for (const workflow of names) {
      const response = await request.post(`${endpoints.proxy}/__test/workflows/run`, {
        data: { workflow, idempotencyKey: "retired", params: {} },
      });
      expect(response.status()).toBe(500);
      expect((await response.json()).error.message).toContain(`Workflow "${workflow}" not found`);
    }
    expect(
      await query(
        endpoints.databases.zaytra_dbos,
        "SELECT workflow_uuid FROM dbos.workflow_status WHERE attributes->>'zaytraOperation' = ANY($1)",
        [names],
      ),
    ).toEqual([]);
  },
);
