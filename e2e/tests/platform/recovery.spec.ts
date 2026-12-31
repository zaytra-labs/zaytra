import { randomUUID } from "node:crypto";
import {
  ProjectUpdateDocument,
  TimelineDocument,
  UpdateMembersDocument,
} from "../../codegen/graphql.js";
import { test } from "../../fixtures/api.js";
import { blockedBy } from "../../fixtures/broker.js";
import { connectDatabase, query } from "../../fixtures/database.js";
import { fileCommands, fileFields } from "../../fixtures/file-command.js";
import { graphql } from "../../fixtures/graphql.js";
import { fileId } from "../../fixtures/media.js";
import { session } from "../../fixtures/session.js";
import { expect, recordWorkflowExecution, zaytraTest } from "../../fixtures/testing.js";

zaytraTest(
  {
    sc: "SC-z1r3",
    surfaces: ["Query.auditEntries", "Mutation.projectUpdate", "Mutation.organizationUpdate"],
    aspect: "recovery",
    title: "Recovery: worker crash between delivery attempts does not duplicate Audit",
  },
  async ({ request, endpoints }) => {
    test.setTimeout(150000);
    expect(process.env.E2E_CONTROL_URL).toBeTruthy();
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
    const context = (await resolved.json()).result;
    const deliveries = [
      {
        action: "audit.auditFactRecorded:batch",
        scope: randomUUID(),
        id: context.project.id,
        target: owner.project.id,
      },
      {
        action: "audit.auditFactRecorded:batch",
        scope: randomUUID(),
        id: context.organizationId,
        target: owner.organizationId,
      },
    ];
    // Both IAM facts can now share one batch and one retry.
    const { action, scope } = deliveries[0]!;
    const fault = await request.post(`${endpoints.proxy}/__test/actions/fault`, {
      data: {
        action,
        projectId: scope,
        mode: "RETRYABLE_THROW",
        times: 1,
        match: { path: "events.0.context.organizationId", includes: context.organizationId },
      },
    });
    expect(fault.status()).toBe(200);
    // Hold this organization's dispatch lock until both events exist. Otherwise the first
    // delivery can finish retrying before the second mutation has even returned.
    const gate = await connectDatabase(endpoints.databases.business);
    try {
      await gate.query("BEGIN");
      await gate.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [
        "domain_events_dispatch:v1:organization:" + context.organizationId,
      ]);
      const organization = (
        await graphql(
          request,
          endpoints.gateway,
          UpdateMembersDocument,
          {
            id: owner.organizationId,
            operations: { fields: { displayName: "Updated organization" } },
          },
          owner.headers,
        )
      ).organizationUpdate;
      expect(organization.userErrors).toEqual([]);
      expect(organization.operationResults).toMatchObject([
        { applied: true, entityId: owner.organizationId },
      ]);
      const updated = await graphql(
        request,
        endpoints.gateway,
        ProjectUpdateDocument,
        {
          projectId: owner.project.id,
          operations: { identity: { name: owner.project.name, displayName: "Updated project" } },
        },
        owner.headers,
      );
      expect(updated.projectUpdate.userErrors).toEqual([]);
    } finally {
      await gate.end();
    }
    {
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
    }
    const pending = await query(
      endpoints.databases.zaytra_dbos,
      "SELECT workflow_uuid, executor_id, recovery_attempts FROM dbos.workflow_status WHERE attributes->>'zaytraOperation' = 'events.deliver' AND attributes->>'zaytraOrganizationId' = $1 AND status = 'PENDING'",
      [context.organizationId],
    );
    expect(pending.length).toBeGreaterThanOrEqual(1);
    const restart = await request.post(`${process.env.E2E_CONTROL_URL}/restart-worker`, {
      headers: { authorization: `Bearer ${process.env.E2E_CONTROL_TOKEN}` },
      timeout: 45000,
    });
    expect(restart.status(), await restart.text()).toBe(200);
    // The project timeline only exposes project-scoped rows. Organization updates use the
    // organization ID with no project, so check both persisted identities directly.
    await expect
      .poll(
        async () => {
          const rows = await query(
            endpoints.databases.business,
            "SELECT event_type, project_id, aggregate_id FROM audit.audit_entries WHERE organization_id=$1 AND action='UPDATE' AND event_type IN ('projectUpdated','organizationUpdated') ORDER BY event_type",
            [context.organizationId],
          );
          return rows;
        },
        { timeout: 90000 },
      )
      .toEqual([
        {
          event_type: "organizationUpdated",
          project_id: null,
          aggregate_id: context.organizationId,
        },
        {
          event_type: "projectUpdated",
          project_id: context.project.id,
          aggregate_id: context.project.id,
        },
      ]);
    for (const { target } of deliveries) {
      const timeline = await graphql(
        request,
        endpoints.gateway,
        TimelineDocument,
        { targetId: target },
        owner.headers,
      );
      const updates = timeline.auditEntries.edges.filter(({ node }) => node.action === "UPDATE");
      expect(updates).toHaveLength(target === owner.project.id ? 1 : 0);
    }
    // The audit row becomes visible before DBOS records final workflow status.
    await expect
      .poll(
        async () => {
          const rows = await query(
            endpoints.databases.zaytra_dbos,
            "SELECT workflow_uuid, status, executor_id, recovery_attempts FROM dbos.workflow_status WHERE workflow_uuid = ANY($1)",
            [pending.map((row) => row.workflow_uuid)],
          );
          return pending.map((previous) => {
            const recovered = rows.find((row) => row.workflow_uuid === previous.workflow_uuid);
            return {
              status: recovered?.status,
              sameExecutor: recovered?.executor_id === previous.executor_id,
              retried: Number(recovered?.recovery_attempts) > Number(previous.recovery_attempts),
            };
          });
        },
        { timeout: 20000 },
      )
      .toEqual(pending.map(() => ({ status: "SUCCESS", sameExecutor: true, retried: true })));
  },
);

zaytraTest(
  {
    sc: ["SC-9774", "SC-3b69", "SC-fe92"],
    workflow: "media.fileUpdate",
    aspect: "recovery",
    title: "Recovery: a crash after the local commit does not repeat it and publishes one event",
  },
  async ({ request, endpoints }) => {
    test.setTimeout(150000);
    const { business } = endpoints.databases;
    const { library, broker, update, holdPublication, workflow, workflows } = await fileCommands(
      request,
      endpoints,
    );
    const id = await library.external();
    const command = update(id, fileFields({ altText: "Committed" }));
    const altText = async () => (await library.rows(id)).file.alt_text;
    const steps = (workflowId: string) =>
      workflows(
        `SELECT function_id, function_name, output FROM dbos.operation_outputs
         WHERE workflow_uuid=$1 ORDER BY function_id`,
        [workflowId],
      );
    const gate = await connectDatabase(business);
    let workflowId: string;
    let interrupted: { executor_id: string; recovery_attempts: string };
    let completed: Awaited<ReturnType<typeof steps>>;
    try {
      await holdPublication(gate, id);
      const accepted = await broker.start(command);
      expect(accepted.status, JSON.stringify(accepted.error)).toBe(202);
      workflowId = accepted.data!.workflowId;
      await blockedBy(business, gate);
      expect(await altText()).toBe("Committed");
      expect(await library.events(id, "fileUpdated")).toEqual([]);
      interrupted = await workflow(workflowId);
      completed = await steps(workflowId);
      expect(completed.length).toBeGreaterThan(0);
      // A repeated local write would replace this value.
      await library.db("UPDATE media.files SET alt_text='Later' WHERE id=$1", [fileId(id)]);

      const restart = await request.post(`${process.env.E2E_CONTROL_URL}/restart-worker`, {
        headers: { authorization: `Bearer ${process.env.E2E_CONTROL_TOKEN}` },
        timeout: 45000,
      });
      expect(restart.status(), await restart.text()).toBe(200);
      await expect
        .poll(async () => Number((await workflow(workflowId)).recovery_attempts), {
          timeout: 60000,
        })
        .toBeGreaterThan(Number(interrupted.recovery_attempts));
      expect(await library.events(id, "fileUpdated")).toEqual([]);
    } finally {
      await gate.end();
    }
    expect(await broker.finish(workflowId, command, 60000)).toMatchObject({
      status: 200,
      result: { file: { id: fileId(id) }, userErrors: [] },
    });
    recordWorkflowExecution({ workflow: command.operation, ok: true });
    expect((await workflow(workflowId)).executor_id).toBe(interrupted.executor_id);
    expect((await steps(workflowId)).slice(0, completed.length)).toEqual(completed);
    expect(await altText()).toBe("Later");
    expect(await library.events(id, "fileUpdated")).toHaveLength(1);
    expect(await library.audits(id, "fileUpdated")).toHaveLength(1);
  },
);
