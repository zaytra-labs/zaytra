import { randomUUID } from "node:crypto";
import { test, expect } from "../../../fixtures/api.js";
import { session } from "../../../fixtures/session.js";
import { graphql } from "../../../fixtures/graphql.js";
import { ProjectUpdateDocument, TimelineDocument } from "../../../codegen/graphql.js";

test("Audit handler: transient failure is retried and creates a single UPDATE record", async ({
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
      requestId: randomUUID(),
    },
  });
  expect(resolved.status()).toBe(200);
  const projectId = (await resolved.json()).result.project.id;
  const action = "audit.projectUpdated:batch";
  const scope = randomUUID();
  const fault = await request.post(`${endpoints.proxy}/__test/actions/fault`, {
    data: {
      action,
      projectId: scope,
      mode: "RETRYABLE_THROW",
      times: 1,
      match: { path: "events.0.payload.projectId", includes: projectId },
    },
  });
  expect(fault.status(), await fault.text()).toBe(200);
  try {
    const result = await graphql(
      request,
      endpoints.gateway,
      ProjectUpdateDocument,
      {
        projectId: owner.project.id,
        operations: { defaults: { timezone: "Europe/Kyiv" } },
      },
      owner.headers,
    );
    expect(result.projectMutation.projectUpdate.userErrors).toEqual([]);
    await expect
      .poll(
        async () => {
          const timeline = (
            await graphql(
              request,
              endpoints.gateway,
              TimelineDocument,
              { targetId: owner.project.id },
              owner.headers,
            )
          ).auditQuery.timeline;
          return timeline.edges.filter(({ node }) => node.action === "UPDATE");
        },
        { timeout: 20000 },
      )
      .toHaveLength(1);
    const stats = await request.post(`${endpoints.proxy}/__test/actions/stats`, {
      data: { action, projectId: scope },
    });
    expect((await stats.json()).calls).toBe(2);
  } finally {
    await request.post(`${endpoints.proxy}/__test/actions/restore`, {
      data: { action, projectId: scope },
    });
  }
});
