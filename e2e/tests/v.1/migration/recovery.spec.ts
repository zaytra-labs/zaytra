import { randomUUID } from "node:crypto";
import { test, expect } from "../../../fixtures/api.js";
import { session } from "../../../fixtures/session.js";
import { graphql } from "../../../fixtures/graphql.js";
import { query } from "../../../fixtures/database.js";
import { ProjectUpdateDocument, TimelineDocument } from "../../../codegen/graphql.js";

test("Recovery: worker crash between delivery attempts does not duplicate Audit", async ({
  request,
  endpoints,
}) => {
  test.setTimeout(150000);
  expect(process.env.E2E_CONTROL_URL).toBeTruthy();
  const owner = await session(request, endpoints.gateway);
  const resolved = await request.post(`${endpoints.iam}/internal/admin-context/resolve`, {
    headers: { authorization: `Bearer ${endpoints.resolverToken}` },
    data: {
      accessToken: owner.token,
      organizationId: owner.organizationId,
      projectName: owner.project.name,
      requestId: randomUUID(),
    },
  });
  expect(resolved.status()).toBe(200);
  const context = (await resolved.json()).result;
  const action = "audit.projectUpdated:batch";
  const scope = randomUUID();
  const fault = await request.post(`${endpoints.proxy}/__test/actions/fault`, {
    data: {
      action,
      projectId: scope,
      mode: "RETRYABLE_THROW",
      times: 1,
      match: { path: "events.0.payload.projectId", includes: context.project.id },
    },
  });
  expect(fault.status()).toBe(200);
  const updated = await graphql(
    request,
    endpoints.gateway,
    ProjectUpdateDocument,
    { projectId: owner.project.id, operations: { defaults: { timezone: "Europe/Kyiv" } } },
    owner.headers,
  );
  expect(updated.projectMutation.projectUpdate.userErrors).toEqual([]);
  await expect
    .poll(
      async () =>
        (
          await (
            await request.post(`${endpoints.proxy}/__test/actions/stats`, {
              data: { action, projectId: scope },
            })
          ).json()
        ).calls,
      { timeout: 15000, intervals: [50, 100] },
    )
    .toBe(1);
  const pending = await query(
    endpoints.databases.zaytra_dbos,
    "SELECT workflow_uuid, executor_id, recovery_attempts FROM dbos.workflow_status WHERE attributes->>'zaytraOperation' = 'events.deliver' AND attributes->>'zaytraOrganizationId' = $1 AND status = 'PENDING'",
    [context.organizationId],
  );
  expect(pending.length).toBeGreaterThan(0);
  const restart = await request.post(`${process.env.E2E_CONTROL_URL}/restart-worker`, {
    headers: { authorization: `Bearer ${process.env.E2E_CONTROL_TOKEN}` },
    timeout: 45000,
  });
  expect(restart.status(), await restart.text()).toBe(200);
  await expect
    .poll(
      async () =>
        (
          await graphql(
            request,
            endpoints.gateway,
            TimelineDocument,
            { targetId: owner.project.id },
            owner.headers,
          )
        ).auditQuery.timeline.edges.filter(({ node }) => node.action === "UPDATE"),
      { timeout: 90000 },
    )
    .toHaveLength(1);
  for (const row of pending) {
    const [recovered] = await query(
      endpoints.databases.zaytra_dbos,
      "SELECT status, executor_id, recovery_attempts FROM dbos.workflow_status WHERE workflow_uuid = $1",
      [row.workflow_uuid],
    );
    expect(recovered.status).toBe("SUCCESS");
    expect(recovered.executor_id).not.toBe(row.executor_id);
    expect(Number(recovered.recovery_attempts)).toBeGreaterThan(Number(row.recovery_attempts));
  }
});
