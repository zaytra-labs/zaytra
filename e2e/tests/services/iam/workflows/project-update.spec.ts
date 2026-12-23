import { ProjectUpdateDocument } from "../../../../codegen/graphql.js";
import { query } from "../../../../fixtures/database.js";
import { graphql } from "../../../../fixtures/graphql.js";
import { session } from "../../../../fixtures/session.js";
import { expect, recordWorkflowExecution, zaytraTest } from "../../../../fixtures/testing.js";

zaytraTest(
  {
    sc: "SC-v5c9",
    surface: "Mutation.projectUpdate",
    workflow: "iam.projectUpdate",
    aspect: "tenant-isolation",
    title: "foreign tenant hides the project; update by the owner keeps the queue and partition",
  },
  async ({ request, endpoints }) => {
    const owner = await session(request, endpoints);
    const outsider = await session(request, endpoints);
    const variables = {
      projectId: owner.project.id,
      operations: { identity: { name: owner.project.name, displayName: "Updated project" } },
    };
    const before = await query(
      endpoints.databases.zaytra_dbos,
      "SELECT count(*)::int AS n FROM dbos.workflow_status WHERE attributes->>'zaytraOperation' = 'iam.projectUpdate'",
    );
    const denied = await graphql(
      request,
      endpoints.gateway,
      ProjectUpdateDocument,
      variables,
      outsider.headers,
    );
    expect(denied.projectUpdate.project).toBeNull();
    expect(denied.projectUpdate.userErrors).toEqual([
      expect.objectContaining({ code: "NOT_FOUND" }),
    ]);
    expect(
      await query(
        endpoints.databases.zaytra_dbos,
        "SELECT count(*)::int AS n FROM dbos.workflow_status WHERE attributes->>'zaytraOperation' = 'iam.projectUpdate'",
      ),
    ).toEqual(before);
    const accepted = await graphql(
      request,
      endpoints.gateway,
      ProjectUpdateDocument,
      variables,
      owner.headers,
    );
    expect(accepted.projectUpdate.userErrors).toEqual([]);
    expect(accepted.projectUpdate.project).toMatchObject({
      id: owner.project.id,
      displayName: "Updated project",
    });
    const [{ id, organization_id: organizationId }] = await query(
      endpoints.databases.business,
      "SELECT id, organization_id FROM iam.project WHERE name = $1 AND deleted_at IS NULL",
      [owner.project.name],
    );
    const rows = await query(
      endpoints.databases.zaytra_dbos,
      "SELECT name, queue_name, queue_partition_key, application_name, status, attributes->>'zaytraProjectId' AS project_id FROM dbos.workflow_status WHERE attributes->>'zaytraOperation' = 'iam.projectUpdate' AND attributes->>'zaytraProjectId' = $1",
      [id],
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ queue_name: "aggregate_mutations", status: "SUCCESS" });
    recordWorkflowExecution({ workflow: "iam.projectUpdate", ok: true });
    expect(rows[0].project_id).toBeTruthy();
    expect(rows[0].queue_partition_key).toBe(
      JSON.stringify(["iam", `${organizationId}:project:${id}`]),
    );
    expect(rows[0].application_name).toMatch(/--(background|monolith)$/);
  },
);
