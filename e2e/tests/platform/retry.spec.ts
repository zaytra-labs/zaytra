import { randomUUID } from "node:crypto";
import { ProjectUpdateDocument, TimelineDocument } from "../../codegen/graphql.js";
import { graphql } from "../../fixtures/graphql.js";
import { session } from "../../fixtures/session.js";
import { expect, zaytraTest } from "../../fixtures/testing.js";

zaytraTest(
  {
    sc: "SC-e9s5",
    surfaces: ["Mutation.projectUpdate", "Query.auditEntries"],
    aspect: "recovery",
    title: "Audit handler: transient failure is retried and creates a single UPDATE record",
  },
  async ({ request, endpoints }) => {
    const owner = await session(request, endpoints);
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
    const entries = async (action: "CREATE" | "UPDATE") => {
      const { auditEntries } = await graphql(
        request,
        endpoints.gateway,
        TimelineDocument,
        { targetId: owner.project.id },
        owner.headers,
      );
      return auditEntries.edges.filter(({ node }) => node.action === action);
    };
    // The fault matches both lifecycle events by project ID. Let CREATE finish first.
    await expect.poll(() => entries("CREATE"), { timeout: 20_000 }).toHaveLength(1);

    const action = "audit.auditFactRecorded:batch";
    const scope = randomUUID();
    const fault = await request.post(`${endpoints.proxy}/__test/actions/fault`, {
      data: {
        action,
        projectId: scope,
        mode: "RETRYABLE_THROW",
        times: 1,
        match: { path: "events.0.subject.id", includes: projectId },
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
          operations: { identity: { name: owner.project.name, displayName: "Updated project" } },
        },
        owner.headers,
      );
      expect(result.projectUpdate.userErrors).toEqual([]);
      await expect.poll(() => entries("UPDATE"), { timeout: 20_000 }).toHaveLength(1);
      const stats = await request.post(`${endpoints.proxy}/__test/actions/stats`, {
        data: { action, projectId: scope },
      });
      expect((await stats.json()).calls).toBe(2);
    } finally {
      await request.post(`${endpoints.proxy}/__test/actions/restore`, {
        data: { action, projectId: scope },
      });
    }
  },
);
