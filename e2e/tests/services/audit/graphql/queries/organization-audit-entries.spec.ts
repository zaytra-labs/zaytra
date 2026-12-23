import { randomUUID } from "node:crypto";
import { decodeGlobalIdByType, GlobalIdEntity } from "@zaytra/graphql-global-id";
import {
  Action,
  ChangeOrganizationRolesDocument,
  CreateAccessRoleDocument,
  OrganizationHistoryDocument,
  OrganizationRoleOperationAction,
  type OrganizationHistoryQueryVariables,
  type OrganizationUpdateInput,
} from "../../../../../codegen/graphql.js";
import {
  auditScope,
  deliver,
  historyReader,
  storedFact,
  withoutReading,
} from "../../../../../fixtures/audit.js";
import { connectDatabase, query } from "../../../../../fixtures/database.js";
import { graphql, graphqlResponse } from "../../../../../fixtures/graphql.js";
import { memberSession, membership } from "../../../../../fixtures/membership.js";
import { expect, zaytraTest } from "../../../../../fixtures/testing.js";

const surface = "Query.organizationAuditEntries";

/** An operator action that IAM reports to the platform journal with a copy for the tenant. */
function holdFact(owner: Parameters<typeof auditScope>[0], linkedTo: "organization" | "project") {
  const { organizationId, projectId } = auditScope(owner);
  const project = linkedTo === "project";
  const subject = project
    ? { type: GlobalIdEntity.Project, id: projectId }
    : { type: GlobalIdEntity.Organization, id: organizationId };
  const eventId = randomUUID();
  const groupId = randomUUID();
  const timestamp = new Date().toISOString();
  return {
    eventId,
    eventType: "auditFactRecorded",
    emitKey: `e2e:${eventId}`,
    eventSequence: 1_000,
    timestamp,
    source: "iam",
    payload: {
      eventType: project ? "projectLifecycleChanged" : "organization.holdChanged",
      commandId: randomUUID(),
      groupId,
      audit: {
        kind: "aggregate-mutation",
        schemaVersion: 1,
        scope: "INSTANCE",
        platform: {
          source: "OPERATOR",
          role: "owner",
          roleEpoch: 1,
          organizationId,
          ...(project ? { projectId } : {}),
          tenantVisible: true,
        },
        projectId: null,
        action: "UPDATE",
        command: "setHold",
        aggregate: subject,
        operations: [
          { position: 0, type: "setHold", action: "UPDATE", target: subject, changes: [] },
        ],
        applications: [
          { groupId, positions: [0], subject, appliedAt: timestamp, applicationSequence: "1" },
        ],
      },
    },
    context: { instanceId: "e2e", correlationId: randomUUID() },
    subject,
    actor: { type: "user", id: randomUUID() },
  };
}

zaytraTest(
  {
    sc: "SC-ah72",
    surface,
    aspects: ["happy-path", "tenant-isolation", "auth-forbidden"],
    title: "organization history has only redacted organization entries, also after retention",
  },
  async ({ request, endpoints }) => {
    const { gateway, databases } = endpoints;
    const { owner, invite, project } = await membership(request, endpoints);
    const facts = {
      organization: holdFact(owner, "organization"),
      project: holdFact(owner, "project"),
    };
    for (const fact of Object.values(facts)) {
      expect(await deliver(request, endpoints, [fact])).toEqual({ success: true });
    }
    const read = async (
      variables: Partial<OrganizationHistoryQueryVariables>,
      headers: Record<string, string> = owner.headers,
    ) =>
      (
        await graphql(
          request,
          gateway,
          OrganizationHistoryDocument,
          { first: 100, details: true, ...variables },
          headers,
        )
      ).organizationAuditEntries;
    const where = { eventType: "organization.holdChanged" };
    const page = await read({ where });
    expect(page.totalCount).toBe(1);
    expect(page.edges[0]!.node).toMatchObject({
      eventId: facts.organization.eventId,
      scope: "ORGANIZATION",
      command: "setHold",
      aggregate: { type: "Organization", id: owner.organizationId },
      actor: { type: "SYSTEM", id: null },
      operations: [],
    });
    expect(JSON.stringify(page)).not.toContain(facts.organization.actor.id);

    // The linked summary of the project belongs to the project history only.
    const all = await read({});
    expect(new Set(all.edges.map(({ node }) => node.scope))).toEqual(new Set(["ORGANIZATION"]));
    expect(all.edges.map(({ node }) => node.eventId)).not.toContain(facts.project.eventId);
    const linked = await historyReader(
      request,
      gateway,
      owner.headers,
    )({ first: 10, where: { eventType: "projectLifecycleChanged" } });
    expect(linked.edges.map(({ node }) => node.eventId)).toEqual([facts.project.eventId]);
    const { "x-project-name": _project, ...organizationOnly } = owner.headers;
    expect(await read({ where }, organizationOnly)).toEqual(page);

    await withoutReading(databases.business, ["audit.audit_operations"], async () => {
      const light = await read({ where, details: false });
      expect(light.edges.map(({ node }) => node.eventId)).toEqual([facts.organization.eventId]);
    });

    const stored = await storedFact(databases.business, facts.organization.eventId);
    const admin = await connectDatabase(databases.business);
    try {
      // Only the clock can end the retention, so the test moves the date of this one record.
      await admin.query("BEGIN");
      await admin.query("SET LOCAL session_replication_role = replica");
      await admin.query(
        `UPDATE audit.platform_audit_entries SET retain_until=now()
         WHERE fact->>'eventId'=$1`,
        [facts.organization.eventId],
      );
      await admin.query("COMMIT");
      const removed = await admin.query(
        "DELETE FROM audit.platform_audit_entries WHERE fact->>'eventId'=$1",
        [facts.organization.eventId],
      );
      expect(removed.rowCount).toBe(1);
    } finally {
      await admin.end();
    }
    expect(await read({ where })).toEqual(page);
    expect(await deliver(request, endpoints, [facts.organization])).toEqual({ success: true });
    expect(await read({ where })).toEqual(page);
    expect(await storedFact(databases.business, facts.organization.eventId)).toEqual(stored);

    const manager = await memberSession(request, endpoints);
    await invite(manager.user.email, (await project()).domain, "manager");
    const { body } = await graphqlResponse(
      request,
      gateway,
      OrganizationHistoryDocument,
      { first: 10, details: true },
      { ...owner.headers, authorization: manager.headers.authorization },
    );
    expect(body?.data ?? null).toBeNull();
    expect(body?.errors).toMatchObject([{ extensions: { code: "FORBIDDEN" } }]);
  },
);

zaytraTest(
  {
    sc: "SC-gq42",
    surfaces: [surface, "Mutation.organizationUpdate"],
    aspects: ["happy-path", "recovery"],
    title: "one event keeps both changes of a role, and a rolled-back batch adds no event",
  },
  async ({ request, endpoints }) => {
    const { owner, id } = await membership(request, endpoints);
    const created = (
      await graphql(
        request,
        endpoints.gateway,
        CreateAccessRoleDocument,
        {
          id,
          input: {
            domain: "org",
            name: "reviewer",
            displayName: "Reviewer",
            permissions: [{ resource: "org.profile", action: Action.Read }],
          },
        },
        owner.headers,
      )
    ).organizationUpdate;
    expect(created.userErrors).toEqual([]);
    const roleId = created.operationResults[0]!.entityId!;
    const submit = async (operations: OrganizationUpdateInput) =>
      (
        await graphql(
          request,
          endpoints.gateway,
          ChangeOrganizationRolesDocument,
          { id, operations },
          owner.headers,
        )
      ).organizationUpdate;
    const rename = (displayName: string) => ({
      action: OrganizationRoleOperationAction.Update,
      update: { roleId, operations: { displayName } },
    });
    const history = async () =>
      (
        await graphql(
          request,
          endpoints.gateway,
          OrganizationHistoryDocument,
          { first: 10, details: true, where: { targetId: roleId } },
          owner.headers,
        )
      ).organizationAuditEntries;
    await expect.poll(async () => (await history()).totalCount, { timeout: 20_000 }).toBe(1);

    const duplicate = {
      action: OrganizationRoleOperationAction.Create,
      create: {
        domain: "org",
        name: "duplicate",
        displayName: "Duplicate",
        permissions: [{ resource: "org.profile", action: Action.Read }],
      },
    };
    const failed = await submit({ roles: [rename("Never stored"), duplicate, duplicate] });
    expect(failed.userErrors).toMatchObject([{ code: "DUPLICATE" }]);
    const changed = await submit({ roles: [rename("Lead reviewer"), rename("Chief reviewer")] });
    expect(changed.userErrors).toEqual([]);
    expect(changed.operationResults.map(({ applied }) => applied)).toEqual([true, true]);

    // The committed batch follows the failed one, so its event also bounds the wait for the other.
    await expect.poll(async () => (await history()).totalCount, { timeout: 20_000 }).toBe(2);
    const { edges } = await history();
    const target = { type: "Role", id: roleId };
    expect(edges[0]!.node).toMatchObject({
      eventType: "organizationUpdated",
      operations: [
        { position: 0, type: "roleUpdate", target },
        { position: 1, type: "roleUpdate", target },
      ],
    });
    expect(edges[1]!.node.operations).toMatchObject([{ position: 0, type: "roleCreate", target }]);
    const published = await query(
      endpoints.databases.business,
      `SELECT event_id FROM public.domain_events WHERE subject_id=$1
       AND event_type='auditFactRecorded' AND payload->>'eventType'='organizationUpdated'`,
      [decodeGlobalIdByType(id, GlobalIdEntity.Organization)],
    );
    expect(published).toHaveLength(2);
  },
);
