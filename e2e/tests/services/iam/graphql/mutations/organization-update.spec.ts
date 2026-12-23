import {
  decodeGlobalIdByType,
  encodeGlobalIdByType,
  GlobalIdEntity,
  parseGlobalId,
  registerGlobalIdTypes,
} from "@zaytra/graphql-global-id";
import {
  AccessRolesDocument,
  OrganizationMemberOperationAction as A,
  Action,
  ChangeOrganizationRolesDocument,
  CheckAccessDocument,
  CreateAccessRoleDocument,
  DeleteAccessRoleDocument,
  ProjectCreateDocument,
  OrganizationRoleOperationAction as R,
  UpdateAccessRoleDocument,
  UpdateMembersDocument,
  type OrganizationUpdateInput,
} from "../../../../../codegen/graphql.js";
import { test } from "../../../../../fixtures/api.js";
import { graphql, graphqlResponse } from "../../../../../fixtures/graphql.js";
import { inWindow } from "../../../../../fixtures/media.js";
import { memberSession, membership } from "../../../../../fixtures/membership.js";
import { expect, zaytraTest } from "../../../../../fixtures/testing.js";
import { finishedWorkflows } from "../../../../../fixtures/workflows.js";
import { randomUUID } from "node:crypto";
import { rmSync, writeFileSync } from "node:fs";
import { query } from "../../../../../fixtures/database.js";
import { DELIVERY } from "../../../../../fixtures/events.js";
import { proposeTo, recipientAccount } from "../../../../../fixtures/ownership.js";
import { session } from "../../../../../fixtures/session.js";

// The Playwright client does not load service declarations.
registerGlobalIdTypes({ OrganizationMember: 1100 });

type Fixtures = Parameters<Parameters<typeof zaytraTest>[1]>[0];
type Stand = Pick<Fixtures, "request" | "endpoints">;
type Group = Awaited<ReturnType<typeof membership>>;
type Account = Awaited<ReturnType<typeof memberSession>>;
type Permission = { resource: string; action: Action };

/** The scope of an organization member without a project selection. */
const inOrganization = (group: Group, account: { headers: { authorization: string } }) => ({
  authorization: account.headers.authorization,
  "x-organization-id": group.id,
});

/** Everything that a refused position must leave untouched. */
async function organizationState({ endpoints }: Pick<Stand, "endpoints">, organizationId: string) {
  const id = parseGlobalId(organizationId).id;
  const rows = (sql: string) => query(endpoints.databases.business, sql, [id]);
  return {
    profile: await rows(
      "SELECT name,display_name,logo_id,updated_at FROM iam.organization WHERE id=$1",
    ),
    memberships: await rows(
      "SELECT id,user_id,is_owner FROM iam.organization_member WHERE organization_id=$1 ORDER BY id",
    ),
    assignments: await rows(
      `SELECT id,user_id,domain,role_id,granted_at,granted_by FROM iam.user_role
       WHERE organization_id=$1 ORDER BY id`,
    ),
    roles: await rows(
      `SELECT r.id,r.domain,r.name,r.display_name,r.description,r.is_system,r.updated_at,
         ARRAY(SELECT p.resource||':'||p.action FROM iam.role_permission p
           WHERE p.role_id=r.id ORDER BY 1) AS permissions
       FROM iam.role r WHERE r.organization_id=$1 ORDER BY r.id`,
    ),
    events: await rows(
      // Operations reports the limits of a new organization at any time later.
      `SELECT event_id FROM public.domain_events WHERE subject_id=$1 AND source='iam'
         AND event_type IN ('organizationUpdated','auditFactRecorded') ORDER BY event_id`,
    ),
  };
}

const assignmentsOf = (
  state: Awaited<ReturnType<typeof organizationState>>,
  account: { user: { id: string } },
) => state.assignments.filter((row) => row.user_id === parseGlobalId(account.user.id).id);

async function changeRoles(
  { request, endpoints }: Stand,
  id: string,
  roles: OrganizationUpdateInput["roles"],
  headers: Record<string, string>,
) {
  const { organizationUpdate } = await graphql(
    request,
    endpoints.gateway,
    ChangeOrganizationRolesDocument,
    { id, operations: { roles } },
    headers,
  );
  return organizationUpdate;
}

async function createRole(
  stand: Stand,
  group: Group,
  domain: string,
  name: string,
  permissions: Permission[],
  description?: string,
) {
  const created = await changeRoles(
    stand,
    group.id,
    [{ action: R.Create, create: { domain, name, displayName: name, description, permissions } }],
    group.owner.headers,
  );
  expect(created.userErrors).toEqual([]);
  return created.operationResults[0]!.entityId!;
}

/** A member whose organization authority is exactly the listed permissions. */
async function delegate(
  stand: Stand,
  group: Group,
  permissions: Permission[],
  projectRole?: { domain: string; role: string },
) {
  const account = await memberSession(stand.request, stand.endpoints);
  const role = "delegate";
  await createRole(stand, group, "org", role, [
    { resource: "org.profile", action: Action.Read },
    ...permissions,
  ]);
  const roles = [{ domain: "org", role }, ...(projectRole ? [projectRole] : [])];
  await group.apply({
    members: [{ action: A.Invite, invite: { email: account.user.email!, roles } }],
  });
  return { ...account, scope: inOrganization(group, account) };
}

async function secondProject({ request, endpoints }: Stand, group: Group) {
  const { projectCreate } = await graphql(
    request,
    endpoints.gateway,
    ProjectCreateDocument,
    {
      input: { organizationId: group.id, name: "q-" + group.owner.suffix, displayName: "Q" },
    },
    group.owner.headers,
  );
  expect(projectCreate.userErrors).toEqual([]);
  return "project:" + parseGlobalId(projectCreate.project!.id).id;
}

async function allowed(
  { request, endpoints }: Stand,
  group: Group,
  account: Account,
  domain: string,
  resource: string,
  action: Action,
) {
  const { check } = await graphql(
    request,
    endpoints.gateway,
    CheckAccessDocument,
    { input: { organizationId: group.id, domain, resource, action } },
    { authorization: account.headers.authorization },
  );
  return check.allowed;
}

/** An active external file in the Media group of the organization. */
async function organizationFile({ endpoints }: Pick<Stand, "endpoints">, organizationId: string) {
  const { business } = endpoints.databases;
  const id = randomUUID();
  const files = await query(
    business,
    `INSERT INTO media.files(id, asset_group_id, provider, origin, url)
     SELECT $1, id, 'URL', 'EXTERNAL', 'https://example.invalid/logo.png' FROM media.asset_groups
     WHERE owner_type='organization' AND owner_id=$2 RETURNING id`,
    [id, parseGlobalId(organizationId).id],
  );
  expect(files).toHaveLength(1);
  await query(business, "INSERT INTO media.file_deletion_states(file_id) VALUES ($1)", [id]);
  return { id, logoId: encodeGlobalIdByType(id, GlobalIdEntity.File) };
}

zaytraTest(
  {
    sc: "SC-om11",
    surface: "Mutation.organizationUpdate",
    workflow: "iam.organizationUpdate",
    aspect: "happy-path",
    title: "a fresh grant replaces the assignment and a new invitation replaces membership",
  },
  async ({ request, endpoints }) => {
    const { owner, apply, roster, project, invite, revoke } = await membership(request, endpoints);
    const { user } = await memberSession(request, endpoints);
    const original = await invite(user.email, "org", "member");
    const removed = await revoke(user.id, "org");
    expect(removed.entityId).toBe(original.member!.id);
    expect((await roster()).members.edges.find((e) => e.node.user.id === user.id)?.node.id).toBe(
      original.entityId,
    );
    const [grant] = await apply({
      members: [
        { action: A.GrantAccess, grantAccess: { userId: user.id, domain: "org", role: "member" } },
      ],
    });
    expect(grant.applied).toBe(true);
    expect(grant.entityId).not.toBe(removed.entityId);
    const [change] = await apply({
      members: [
        { action: A.ChangeRole, changeRole: { userId: user.id, domain: "org", role: "admin" } },
      ],
    });
    expect(change.entityId).toBe(grant.entityId);
    const [deleted] = await apply({ members: [{ action: A.Remove, remove: { userId: user.id } }] });
    expect(deleted.entityId).toBe(original.entityId);
    const invited = await invite(user.email, (await project()).domain, "viewer");
    expect(invited.entityId).not.toBe(original.entityId);
    expect(invited.member?.user.id).toBe(user.id);
    await finishedWorkflows(endpoints.databases.zaytra_dbos, owner, "iam.organizationUpdate");
  },
);

zaytraTest(
  {
    sc: "SC-om12",
    surface: "Mutation.organizationUpdate",
    aspect: "validation",
    title: "every account input rejects membership and assignment IDs before the batch starts",
  },
  async ({ request, endpoints }) => {
    const { owner, invite, update, roster } = await membership(request, endpoints);
    const { user } = await memberSession(request, endpoints);
    const invited = await invite(user.email, "org", "member");
    const before = await roster();
    for (const userId of [
      invited.entityId!,
      invited.member!.id,
      parseGlobalId(owner.organizationId).id,
      encodeGlobalIdByType(parseGlobalId(user.id).id, GlobalIdEntity.Member),
      owner.organizationId,
      "",
      "broken",
    ]) {
      const target = { userId, domain: "org", role: "admin" };
      for (const [key, op] of [
        ["grantAccess", { action: A.GrantAccess, grantAccess: target }],
        ["changeRole", { action: A.ChangeRole, changeRole: target }],
        ["removeAccess", { action: A.RemoveAccess, removeAccess: { userId, domain: "org" } }],
        ["remove", { action: A.Remove, remove: { userId } }],
      ] as const) {
        const result = await update({
          members: [{ action: A.Remove, remove: { userId: user.id } }, op],
        });
        expect(result).toMatchObject({
          organization: null,
          operationResults: [],
          userErrors: [
            { code: "INVALID_ID", field: ["operations", "members", "1", key, "userId"] },
          ],
        });
      }
      expect(
        await update({ ownership: { proposalId: "invalid-" + userId, commandKey: "invalid" } }),
      ).toMatchObject({
        operationResults: [],
        userErrors: [{ code: "INVALID_ID", field: ["operations", "ownership", "proposalId"] }],
      });
    }
    expect(await roster()).toEqual(before);
  },
);

for (const allowed of [true, false]) {
  zaytraTest(
    {
      sc: allowed ? ["SC-ag14", "SC-ou25"] : "SC-ag15",
      aspect: allowed ? "happy-path" : "auth-forbidden",
      surface: "Mutation.organizationUpdate",
      title: allowed
        ? "membership authority suffices for first grants in both domains"
        : "project management alone cannot grant roles in either domain",
    },
    async ({ request, endpoints }) => {
      const { id, owner, invite, apply, project, revoke, update, roster } = await membership(
        request,
        endpoints,
      );
      const actor = await memberSession(request, endpoints),
        target = await memberSession(request, endpoints);
      const { domain } = await project();
      const name = allowed ? "member-editor" : "project-editor";
      const created = (
        await graphql(
          request,
          endpoints.gateway,
          CreateAccessRoleDocument,
          {
            id,
            input: {
              domain: "org",
              name,
              displayName: "Limited editor",
              permissions: [
                { resource: allowed ? "org.members" : "org.projects", action: Action.Write },
                { resource: "org.profile", action: Action.Read },
                ...(!allowed ? [{ resource: "org.members", action: Action.Read }] : []),
              ],
            },
          },
          owner.headers,
        )
      ).organizationUpdate;
      expect(created.userErrors).toEqual([]);
      await invite(actor.user.email, "org", name);
      await apply({
        members: [
          { action: A.GrantAccess, grantAccess: { userId: actor.user.id, domain, role: "viewer" } },
        ],
      });
      await invite(target.user.email, "org", "member");
      await revoke(target.user.id, "org");
      if (allowed) {
        const before = await roster();
        const combined = await update(
          {
            fields: { displayName: "Requires profile write" },
            members: [
              {
                action: A.GrantAccess,
                grantAccess: { userId: target.user.id, domain, role: "viewer" },
              },
            ],
          },
          { ...owner.headers, authorization: actor.headers.authorization },
        );
        expect(combined.userErrors).toMatchObject([
          { code: "FORBIDDEN", field: ["operations", "fields"] },
        ]);
        expect(combined.operationResults).toMatchObject([
          { type: "FIELDS", applied: false, errors: [{ code: "FORBIDDEN" }] },
          { type: "MEMBER", applied: false, errors: [{ code: "BATCH_SKIPPED" }] },
        ]);
        expect(await roster()).toEqual(before);
        expect((await project()).members.some((m) => m.user.id === target.user.id)).toBe(false);
      }
      for (const [scope, role] of [
        [domain, "viewer"],
        ["org", "member"],
      ] as const) {
        const result = await update(
          {
            members: [
              {
                action: A.GrantAccess,
                grantAccess: { userId: target.user.id, domain: scope, role },
              },
            ],
          },
          { ...owner.headers, authorization: actor.headers.authorization },
        );
        if (allowed) {
          expect(result.userErrors).toEqual([]);
          expect(result.operationResults).toMatchObject([
            { applied: true, member: { role, grantedBy: { id: actor.user.id } } },
          ]);
        } else {
          expect(result.userErrors).toMatchObject([{ code: "FORBIDDEN" }]);
          expect(result.operationResults[0]?.applied).toBe(false);
        }
        const assignments =
          scope === "org" ? (await roster()).membership.members : (await project()).members;
        expect(assignments.some((m) => m.user.id === target.user.id)).toBe(allowed);
      }
    },
  );
}

zaytraTest(
  {
    sc: ["SC-rc11", "SC-ru11", "SC-rd15"],
    surface: "Mutation.organizationUpdate",
    aspects: ["idempotency", "auth-forbidden"],
    title:
      "role create, update and deletion replay across project selections and revoke existing grants",
  },
  async ({ request, endpoints }) => {
    const { owner, id, invite, roster } = await membership(request, endpoints);
    const actor = await memberSession(request, endpoints);
    const q = (
      await graphql(
        request,
        endpoints.gateway,
        ProjectCreateDocument,
        { input: { organizationId: id, name: "q-" + owner.suffix, displayName: "Q" } },
        owner.headers,
      )
    ).projectCreate.project!;
    const other = { ...owner.headers, "x-project-name": q.name };
    const limited = { ...owner.headers, authorization: actor.headers.authorization };
    const permissions = [{ resource: "org.profile", action: Action.Read }];
    const create = async (headers: typeof owner.headers) =>
      (
        await graphql(
          request,
          endpoints.gateway,
          CreateAccessRoleDocument,
          {
            id,
            input: {
              domain: "org",
              name: "auditor",
              displayName: "Auditor",
              permissions,
            },
          },
          headers,
        )
      ).organizationUpdate;
    const first = await create(owner.headers);
    expect(first.userErrors).toEqual([]);
    expect(await create(other)).toEqual(first);
    const roleId = first.operationResults[0]!.role!.id;
    expect(first.operationResults[0]).toMatchObject({
      position: 0,
      applied: true,
      entityId: roleId,
      errors: [],
    });
    const initial = await invite(actor.user.email, "org", "auditor");
    const read = async () =>
      (
        await graphql(
          request,
          endpoints.gateway,
          CheckAccessDocument,
          { input: { organizationId: id, domain: "org", resource: "org.members", action: "read" } },
          limited,
        )
      ).check.allowed;
    expect(await read()).toBe(false);
    const update = async (headers: typeof owner.headers) =>
      (
        await graphql(
          request,
          endpoints.gateway,
          UpdateAccessRoleDocument,
          {
            id,
            roleId,
            operations: {
              displayName: "Reader",
              permissions: [...permissions, { resource: "org.members", action: Action.Read }],
            },
          },
          headers,
        )
      ).organizationUpdate;
    const remove = async (headers: typeof owner.headers) =>
      (await graphql(request, endpoints.gateway, DeleteAccessRoleDocument, { id, roleId }, headers))
        .organizationUpdate;
    expect((await update(limited)).userErrors).toMatchObject([{ code: "FORBIDDEN" }]);
    const changed = await update(owner.headers);
    expect(changed.userErrors).toEqual([]);
    expect(changed.operationResults[0]?.role?.id).toBe(roleId);
    expect(changed.operationResults.some((op) => op.applied)).toBe(true);
    expect(await update(other)).toEqual(changed);
    expect(await read()).toBe(true);
    expect((await remove(limited)).userErrors).toMatchObject([{ code: "FORBIDDEN" }]);
    const removed = await remove(owner.headers);
    expect(removed).toMatchObject({
      operationResults: [{ position: 0, applied: true, entityId: roleId, errors: [] }],
      userErrors: [],
    });
    expect(await remove(other)).toEqual(removed);
    expect(await read()).toBe(false);
    const state = await roster();
    expect(state.membership.members.some((m) => m.user.id === actor.user.id)).toBe(false);
    expect(state.members.edges.some((e) => e.node.id === initial.entityId)).toBe(true);
  },
);

zaytraTest(
  {
    sc: "SC-gq35",
    surface: "Mutation.organizationUpdate",
    aspects: ["validation", "idempotency"],
    title:
      "role batches preserve positions, reject the final duplicate atomically and return current identities",
  },
  async ({ request, endpoints }) => {
    const { owner, id, roster } = await membership(request, endpoints);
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
    const create = (name: string) => ({
      action: R.Create,
      create: {
        domain: "org",
        name,
        displayName: name,
        permissions: [{ resource: "org.profile", action: Action.Read }],
      },
    });
    const first = create("batch_reader");
    const second = create("batch_author");
    const before = await roster();
    const fields = { displayName: "Organization with custom roles" };
    const failed = await submit({ fields, roles: [first, first] });
    expect(failed.userErrors).toMatchObject([
      { code: "DUPLICATE", field: ["operations", "roles", "1", "create", "name"] },
    ]);
    expect(failed.operationResults.every((op) => !op.applied && !op.entityId)).toBe(true);
    const unchanged = await roster();
    expect(unchanged.displayName).toBe(before.displayName);
    expect(unchanged.membership.roles).not.toContainEqual({ name: first.create.name });

    const committed = await submit({ fields, roles: [first, second] });
    expect(committed.userErrors).toEqual([]);
    expect(committed.operationResults).toMatchObject([
      { position: 0, type: "FIELDS", applied: true, role: null },
      { position: 1, type: "ROLE", applied: true, role: { name: first.create.name } },
      { position: 2, type: "ROLE", applied: true, role: { name: second.create.name } },
    ]);
    const [a, b] = committed.operationResults.slice(1).map((op) => op.role!.id);
    expect(a).not.toBe(b);
    expect((await roster()).displayName).toBe(fields.displayName);
    const changed = await submit({
      roles: [
        { action: R.Update, update: { roleId: a!, operations: { displayName: "Reader" } } },
        { action: R.Delete, delete: { roleId: b! } },
      ],
    });
    expect(changed.userErrors).toEqual([]);
    expect(changed.operationResults).toMatchObject([
      { position: 0, applied: true, entityId: a, role: { id: a, displayName: "Reader" } },
      { position: 1, applied: true, entityId: b, role: null },
    ]);
  },
);

zaytraTest(
  {
    sc: ["SC-om15", "SC-om16"],
    surfaces: ["Mutation.organizationUpdate", "Query.organizationAuditEntries"],
    aspect: "happy-path",
    title: "membership and assignment identities survive role changes and revocation",
  },
  async ({ request, endpoints }) => {
    test.setTimeout(120_000);
    const owner = await session(request, endpoints);
    const account = await memberSession(request, endpoints);
    const userId = account.user.id;
    const domain = "project:" + decodeGlobalIdByType(owner.project.id, GlobalIdEntity.Project);
    const organizationId = decodeGlobalIdByType(owner.organizationId, GlobalIdEntity.Organization);
    const events = () =>
      query(
        endpoints.databases.business,
        "SELECT payload FROM public.domain_events WHERE subject_id=$1 AND event_type='auditFactRecorded' AND payload->>'eventType'='organizationUpdated'",
        [organizationId],
      );
    const update = async (operations: unknown) => {
      const response = (
        await graphqlResponse(
          request,
          endpoints.gateway,
          `
  mutation Change($id: ID!, $operations: OrganizationUpdateInput!) {
    organizationUpdate(organizationId: $id, operations: $operations) {
      operationResults {
        applied
        entityId
        member {
          id
          role
        }
        errors {
          code
          field
        }
      }
      userErrors {
        code
        field
        message
      }
    }
  }
`,
          { id: owner.organizationId, operations },
          owner.headers,
        )
      ).response;
      expect(response.status()).toBe(200);
      const body = await response.json();
      expect(body.errors).toBeUndefined();
      return body.data.organizationUpdate;
    };
    const submit = async (operation: unknown) => {
      const result = await update({ members: [operation] });
      expect(result.userErrors).toEqual([]);
      expect(result.operationResults[0].applied).toBe(true);
      return result.operationResults[0];
    };

    const rejected = await update({
      members: [
        {
          action: "CHANGE_ROLE",
          changeRole: { userId: owner.user.id, domain: "org", role: "member" },
        },
      ],
    });
    expect(rejected.userErrors).toMatchObject([
      { code: "FORBIDDEN", field: ["operations", "members", "0", "changeRole", "userId"] },
    ]);
    expect(await events()).toHaveLength(0);
    const invited = await submit({
      action: "INVITE",
      invite: {
        email: account.user.email,
        roles: [
          { domain, role: "viewer" },
          { domain: "org", role: "member" },
        ],
      },
    });
    const membership = parseGlobalId(invited.entityId);
    expect(membership.typeName).toBe("OrganizationMember");
    const assignment = parseGlobalId(invited.member.id);
    expect(assignment.typeName).toBe("Member");
    const changed = await submit({
      action: "CHANGE_ROLE",
      changeRole: { userId, domain, role: "manager" },
    });
    expect(changed.entityId).toBe(invited.member.id);
    expect(changed.member).toMatchObject({ id: invited.member.id, role: "manager" });
    const revoked = await submit({ action: "REMOVE_ACCESS", removeAccess: { userId, domain } });
    expect(revoked.entityId).toBe(invited.member.id);
    const revokedOrg = await submit({
      action: "REMOVE_ACCESS",
      removeAccess: { userId, domain: "org" },
    });
    const orgAssignment = parseGlobalId(revokedOrg.entityId);
    expect(orgAssignment.typeName).toBe("Member");
    expect(
      new Set([membership.id, assignment.id, orgAssignment.id, parseGlobalId(userId).id]).size,
    ).toBe(4);
    const grantAccess = { userId, domain, role: "viewer" };
    const granted = await submit({ action: "GRANT_ACCESS", grantAccess });
    expect(granted.entityId).toBe(granted.member.id);
    expect(granted.entityId).not.toBe(revoked.entityId);
    const grant = parseGlobalId(granted.entityId);
    expect(grant.typeName).toBe("Member");
    const conflicting = await update({
      members: [{ action: "GRANT_ACCESS", grantAccess: { ...grantAccess, role: "manager" } }],
    });
    expect(conflicting.userErrors).toMatchObject([
      { code: "CONFLICT", field: ["operations", "members", "0", "grantAccess", "role"] },
    ]);
    const removed = await submit({ action: "REMOVE", remove: { userId } });
    expect(removed.entityId).toBe(invited.entityId);
    const orgHeaders = { ...owner.headers };
    const headers: Record<string, string> = { ...orgHeaders };
    delete headers["x-project-name"];
    await expect
      .poll(async () => {
        const response = (
          await graphqlResponse(
            request,
            endpoints.gateway,
            `query OrganizationHistory($id:ID!){organizationAuditEntries(first:10,where:{targetId:$id}){totalCount edges{node{id scope commandId groupId applications{positions}}}}}`,
            { id: invited.entityId },
            headers,
          )
        ).response;
        const result = await response.json();
        return result.data?.organizationAuditEntries?.edges.map(
          ({ node }: { node: { scope: string } }) => node.scope,
        );
      }, DELIVERY)
      .toEqual(["ORGANIZATION", "ORGANIZATION"]);
    const audit = (await events()).map(({ payload }) => payload.audit.operations[0]);
    expect(audit).toHaveLength(6);
    for (const [type, entity] of [
      ["memberInvite", membership],
      ["memberRoleChange", assignment],
      ["memberAccessRemove", assignment],
      ["memberAccessRemove", orgAssignment],
      ["memberAccessGrant", grant],
      ["memberRemove", membership],
    ] as const) {
      expect(audit).toContainEqual(
        expect.objectContaining({ type, target: { type: entity.typeName, id: entity.id } }),
      );
    }
    expect(audit.find((operation) => operation.type === "memberInvite").changes).toHaveLength(2);
  },
);

zaytraTest(
  {
    sc: ["SC-ag17", "SC-ou40"],
    surface: "Mutation.organizationUpdate",
    aspect: "idempotency",
    title: "late delivery of C1 cannot replace a new assignment after loss of completed history",
  },
  async ({ request, endpoints }) => {
    test.setTimeout(60000);
    const owner = await session(request, endpoints);
    const member = await memberSession(request, endpoints);
    const organizationId = decodeGlobalIdByType(owner.organizationId, GlobalIdEntity.Organization);
    const userId = member.user.id;
    const domain = "project:" + decodeGlobalIdByType(owner.project.id, GlobalIdEntity.Project);
    const { business, zaytra_dbos } = endpoints.databases;
    const q = (
      await graphql(
        request,
        endpoints.gateway,
        ProjectCreateDocument,
        {
          input: {
            organizationId: owner.organizationId,
            name: "q-" + randomUUID(),
            displayName: "Q",
          },
        },
        owner.headers,
      )
    ).projectCreate.project!;
    const submit = async (operation: unknown, headers = owner.headers) => {
      const response = (
        await graphqlResponse(
          request,
          endpoints.gateway,
          `
  mutation Change($id: ID!, $input: OrganizationUpdateInput!) {
    organizationUpdate(organizationId: $id, operations: $input) {
      operationResults {
        applied
        entityId
        member {
          id
        }
      }
      userErrors {
        code
        field
      }
    }
  }
`,
          { id: owner.organizationId, input: { members: [operation] } },
          headers,
        )
      ).response;
      const body = await response.json();
      expect(body.errors).toBeUndefined();
      const update = body.data.organizationUpdate;
      expect(update.userErrors).toEqual([]);
      return update.operationResults[0];
    };
    await submit({
      action: "INVITE",
      invite: { email: member.user.email, roles: [{ domain: "org", role: "member" }] },
    });
    const grant = { action: "GRANT_ACCESS", grantAccess: { userId, domain, role: "viewer" } };
    const clock = process.env.E2E_ADMISSION_CLOCK!;
    const origin = Math.ceil(Date.now() / 10000) * 10000;
    const at = (ms: number) => writeFileSync(clock, String(origin + ms), { mode: 0o600 });
    try {
      at(4900);
      const [first, concurrent] = await Promise.all([submit(grant), submit(grant)]);
      expect(concurrent).toEqual(first);
      expect(first).toMatchObject({ applied: true, member: { id: first.entityId } });
      const x = parseGlobalId(first.entityId).id;
      const [command] = await query(
        business,
        `SELECT organization_id AS "organizationId",actor_id AS "actorId",
    command_id AS "commandId", input_hash AS "inputHash" FROM iam.organization_update_result
    WHERE organization_id=$1 AND outcome#>>'{operations,0,entity,id}'=$2 AND completed_at IS NOT NULL AND event_accepted_at IS NOT NULL`,
        [organizationId, x],
      );
      expect(command).toBeDefined();
      const recover = (callerService: string, params = command) =>
        request.post(endpoints.proxy + "/__test/actions/call", {
          data: { action: "iam.recoverOrganizationUpdate", callerService, params },
        });
      expect((await recover("apps")).status()).toBe(500);
      expect((await recover("iam", { ...command, inputHash: "wrong" })).status()).toBe(500);
      // Complete all retention phases before redelivery. The step tables have no cascading FK.
      const expire = async (workflowId: string) => {
        expect(business).toMatch(/^migration_[0-9a-f]{32}_business$/);
        expect(zaytra_dbos).toBe(business.replace(/_business$/, "_dbos"));
        const expired = await query(
          zaytra_dbos,
          `WITH done AS (
       DELETE FROM dbos.workflow_status WHERE workflow_uuid=$1 AND status='SUCCESS' RETURNING workflow_uuid
      ), inputs AS (DELETE FROM dbos.workflow_input USING done WHERE workflow_input.workflow_uuid=done.workflow_uuid),
      outputs AS (DELETE FROM dbos.workflow_output USING done WHERE workflow_output.workflow_uuid=done.workflow_uuid),
      steps AS (DELETE FROM dbos.operation_outputs USING done WHERE operation_outputs.workflow_uuid=done.workflow_uuid)
      SELECT workflow_uuid FROM done`,
          [workflowId],
        );
        expect(expired).toEqual([{ workflow_uuid: workflowId }]);
        await query(business, "DELETE FROM dbos.transaction_completion WHERE workflow_id=$1", [
          workflowId,
        ]);
      };
      expect(zaytra_dbos).toMatch(/^migration_[0-9a-f]{32}_dbos$/);
      await expire(command.commandId);
      await submit({ action: "REMOVE_ACCESS", removeAccess: { userId, domain } });
      const [reservation] = await query(
        zaytra_dbos,
        "SELECT first_ms,expires_ms FROM workflow_runtime.command_window WHERE command_id=$1",
        [command.commandId],
      );
      expect(Number(reservation.first_ms)).toBe(origin + 4900);
      expect(Number(reservation.expires_ms)).toBe(origin + 9900);
      at(5100);
      const replay = await submit(grant, { ...owner.headers, "x-project-name": q.name });
      expect(replay).toMatchObject({ applied: true, entityId: first.entityId, member: null });
      await expire(command.commandId);
      const receipt = await recover("iam");
      expect(receipt.status()).toBe(200);
      expect((await receipt.json()).result.operations[0].entity.id).toBe(x);
      const assignments = () =>
        query(
          business,
          "SELECT id FROM iam.user_role WHERE organization_id=$1 AND user_id=$2 AND domain=$3",
          [organizationId, parseGlobalId(userId).id, domain],
        );
      expect(await assignments()).toEqual([]);
      at(9900);
      const second = await submit(grant);
      const y = parseGlobalId(second.entityId).id;
      expect(y).not.toBe(x);
      const events = () =>
        query(
          business,
          "SELECT event_id FROM public.domain_events WHERE subject_id=$1 AND event_type='organizationUpdated' ORDER BY event_id",
          [organizationId],
        );
      const before = await events();
      expect(before).toHaveLength(4);
      // Model lost acknowledgements after Events persisted the event. Remove only the completed
      // child from this run. The domain record and assignment from C2 must survive redelivery.
      expect(business).toMatch(/^migration_[0-9a-f]{32}_business$/);
      const [child] = await query(
        business,
        `SELECT parent_workflow_id FROM public.domain_events
    WHERE event_id=(SELECT outcome->>'eventId' FROM iam.organization_update_result
      WHERE organization_id=$1 AND command_id=$2)`,
        [organizationId, command.commandId],
      );
      expect(child.parent_workflow_id).toBeTruthy();
      await expire(child.parent_workflow_id);
      expect(
        await query(
          business,
          `UPDATE iam.organization_update_result SET completed_at=NULL,event_accepted_at=NULL
    WHERE organization_id=$1 AND command_id=$2 AND completed_at IS NOT NULL RETURNING command_id`,
          [organizationId, command.commandId],
        ),
      ).toHaveLength(1);
      // Lose the admission acknowledgement as well. A forged receipt must leave the
      // reservation untouched even after expiry and cleanup of both DBOS histories.
      const windowState = () =>
        query(
          zaytra_dbos,
          "SELECT state FROM workflow_runtime.command_window WHERE command_id=$1",
          [command.commandId],
        );
      await query(
        zaytra_dbos,
        "UPDATE workflow_runtime.command_window SET state='reserved' WHERE command_id=$1",
        [command.commandId],
      );
      expect((await recover("iam", { ...command, inputHash: "wrong" })).status()).toBe(500);
      expect(await windowState()).toEqual([{ state: "reserved" }]);
      const late = await recover("iam");
      expect(await windowState()).toEqual([{ state: "accepted" }]);
      expect(late.status()).toBe(200);
      expect((await late.json()).result.operations[0].entity.id).toBe(x);
      expect(await assignments()).toEqual([{ id: y }]);
      expect(await events()).toEqual(before);
      expect(
        await query(
          business,
          `SELECT command_id FROM iam.organization_update_result
    WHERE organization_id=$1 AND command_id=$2 AND completed_at IS NOT NULL AND event_accepted_at IS NOT NULL`,
          [organizationId, command.commandId],
        ),
      ).toHaveLength(1);
      expect(
        await query(
          zaytra_dbos,
          "SELECT workflow_uuid FROM dbos.workflow_status WHERE workflow_uuid=$1",
          [command.commandId],
        ),
      ).toEqual([]);
    } finally {
      rmSync(clock, { force: true });
    }
  },
);

zaytraTest(
  {
    sc: "SC-ou35",
    surface: "Mutation.organizationUpdate",
    aspect: "error",
    title: "a rejected position skips the other positions and preserves only primary user errors",
  },
  async ({ request, endpoints }) => {
    const { owner, update, roster } = await membership(request, endpoints);
    const before = await roster();
    const result = await update({
      fields: { displayName: "Changed" },
      members: [
        {
          action: A.GrantAccess,
          grantAccess: { userId: owner.user.id, domain: "org", role: "member" },
        },
        { action: A.Remove, remove: { userId: owner.user.id } },
      ],
    });
    expect(result.organization).toBeNull();
    expect(result.userErrors).toMatchObject([
      { code: "FORBIDDEN", field: ["operations", "members", "0", "grantAccess", "userId"] },
    ]);
    expect(result.operationResults.map((op) => op.errors[0]?.code)).toEqual([
      "BATCH_SKIPPED",
      "FORBIDDEN",
      "BATCH_SKIPPED",
    ]);
    for (const op of result.operationResults) {
      expect(op).toMatchObject({ applied: false, entityId: null, member: null });
    }
    expect(await roster()).toEqual(before);
  },
);

zaytraTest(
  {
    sc: "SC-ou33",
    surface: "Mutation.organizationUpdate",
    aspect: "idempotency",
    title: "a no-op grant preserves positions and audit numbering",
  },
  async ({ request, endpoints }) => {
    const { id, apply, invite } = await membership(request, endpoints);
    const target = await memberSession(request, endpoints);
    const member = await memberSession(request, endpoints);
    await invite(member.user.email, "org", "member");
    const facts = () =>
      query(
        endpoints.databases.business,
        "select event_id,payload from public.domain_events where subject_id=$1 and event_type='auditFactRecorded' and payload->>'eventType'='organizationUpdated'",
        [parseGlobalId(id).id],
      );
    const setup = new Set((await facts()).map((row) => row.event_id));
    const operations = {
      fields: { displayName: "Edited" },
      members: [
        {
          action: A.GrantAccess,
          grantAccess: { userId: member.user.id, domain: "org", role: "member" },
        },
        {
          action: A.Invite,
          invite: { email: target.user.email, roles: [{ domain: "org", role: "member" }] },
        },
      ],
    };
    const clock = process.env.E2E_ADMISSION_CLOCK!;
    writeFileSync(clock, String(Date.now()), { mode: 0o600 });
    try {
      const ops = await apply(operations);
      expect(ops.map((op) => op.applied)).toEqual([true, false, true]);
      expect(ops[0].entityId).toBe(id);
      expect(await apply(operations)).toEqual(ops);
    } finally {
      rmSync(clock, { force: true });
    }
    const events = (await facts()).filter((row) => !setup.has(row.event_id));
    expect(events).toHaveLength(1);
    expect(
      events[0].payload.audit.operations.map((op: { position: number }) => op.position),
    ).toEqual([0, 2]);
  },
);

zaytraTest(
  {
    sc: "SC-ar15",
    surface: "Mutation.organizationUpdate",
    aspect: "happy-path",
    title: "the first grant in each domain records the actor and preserves neighboring assignments",
  },
  async ({ request, endpoints }) => {
    const { owner, apply, invite, revoke, project, roster } = await membership(request, endpoints);
    const { user } = await memberSession(request, endpoints);
    const original = await invite(user.email, "org", "member");
    await revoke(user.id, "org");
    const { domain } = await project();
    const [p, org] = await apply({
      members: [
        { action: A.GrantAccess, grantAccess: { userId: user.id, domain, role: "viewer" } },
        { action: A.GrantAccess, grantAccess: { userId: user.id, domain: "org", role: "member" } },
      ],
    });
    for (const grant of [p, org]) {
      expect(grant.member).toMatchObject({
        id: grant.entityId,
        user: { id: user.id },
        grantedBy: { id: owner.user.id },
      });
    }
    expect((await project()).members.find((m) => m.user.id === user.id)?.id).toBe(p.entityId);
    const current = await roster();
    expect(current.members.edges.find((e) => e.node.user.id === user.id)?.node.id).toBe(
      original.entityId,
    );
    expect(current.membership.members.find((m) => m.user.id === user.id)?.id).toBe(org.entityId);
  },
);

zaytraTest(
  {
    sc: "SC-ou29",
    surface: "Mutation.organizationUpdate",
    aspect: "error",
    title: "a real acceptance and a later invalid membership change are atomic",
  },
  async ({ request, endpoints }) => {
    const group = await membership(request, endpoints);
    const { owner, update, roster, id } = group;
    const recipient = await recipientAccount(request, endpoints);
    const proposalId = await proposeTo(request, endpoints, group, recipient);
    const headers = { ...(await recipient.reauthenticate()), "x-organization-id": id };
    const before = await roster();
    const db = endpoints.databases.business;
    const org = parseGlobalId(id).id;
    const changes = () =>
      query(
        db,
        "select event_id from public.domain_events where subject_id=$1 and event_type='organization.ownerChanged'",
        [org],
      );
    for (const { member, code, path } of [
      {
        member: { action: A.Remove, remove: { userId: recipient.user.id } },
        code: "FORBIDDEN",
        path: ["remove", "userId"],
      },
      {
        member: {
          action: A.ChangeRole,
          changeRole: { userId: recipient.user.id, domain: "org", role: "member" },
        },
        code: "FORBIDDEN",
        path: ["changeRole", "userId"],
      },
      {
        member: {
          action: A.RemoveAccess,
          removeAccess: { userId: recipient.user.id, domain: "org" },
        },
        code: "FORBIDDEN",
        path: ["removeAccess", "userId"],
      },
      // A different member passes the self-target guard. Preview must reach the grant after acceptance.
      {
        member: {
          action: A.GrantAccess,
          grantAccess: { userId: owner.user.id, domain: "org", role: "member" },
        },
        code: "CONFLICT",
        path: ["grantAccess", "role"],
      },
    ]) {
      const result = await update(
        {
          fields: { displayName: "Should not persist" },
          ownership: { proposalId, commandKey: randomUUID() },
          members: [member],
        },
        headers,
      );
      expect(result.userErrors).toMatchObject([
        { code, field: ["operations", "members", "0", ...path] },
      ]);
      expect(result.operationResults).toHaveLength(3);
      expect(result.operationResults[2].errors[0].code).toBe(code);
      expect(result.operationResults.every((op) => !op.applied && !op.entityId)).toBe(true);
      expect(await roster()).toEqual(before);
      expect(await changes()).toHaveLength(0);
    }
    const accepted = await update({ ownership: { proposalId, commandKey: randomUUID() } }, headers);
    expect(accepted.userErrors).toEqual([]);
    expect(accepted.operationResults[0].applied).toBe(true);
    expect(await changes()).toHaveLength(1);
  },
);

zaytraTest(
  {
    sc: "SC-ou40",
    surface: "Mutation.organizationUpdate",
    aspect: "idempotency",
    title: "keeps the original assignment identity and reads the current role on replay",
  },
  async ({ request, endpoints }) => {
    const { update, invite, apply, revoke } = await membership(request, endpoints);
    const { user } = await memberSession(request, endpoints);
    await invite(user.email, "org", "member");
    const grant = {
      members: [
        { action: A.GrantAccess, grantAccess: { userId: user.id, domain: "org", role: "member" } },
      ],
    };
    const clock = process.env.E2E_ADMISSION_CLOCK!;
    writeFileSync(clock, String(Date.now()), { mode: 0o600 });
    try {
      const [noop] = await apply(grant);
      expect(noop).toMatchObject({ applied: false, member: { id: noop.entityId, role: "member" } });
      const [change] = await apply({
        members: [
          { action: A.ChangeRole, changeRole: { userId: user.id, domain: "org", role: "admin" } },
        ],
      });
      expect(change.entityId).toBe(noop.entityId);
      expect((await update(grant)).operationResults[0]).toMatchObject({
        applied: false,
        entityId: noop.entityId,
        member: change.member,
      });
      await revoke(user.id, "org");
      expect((await update(grant)).operationResults[0]).toMatchObject({
        applied: false,
        entityId: noop.entityId,
        member: null,
      });
    } finally {
      rmSync(clock, { force: true });
    }
  },
);

zaytraTest(
  {
    sc: ["SC-ar13", "SC-ar14", "SC-mc16", "SC-mc17"],
    surface: "Mutation.organizationUpdate",
    aspects: ["validation", "tenant-isolation"],
    title: "roles and recipients are resolved only in the exact domain of the command",
  },
  async ({ request, endpoints }) => {
    test.setTimeout(60_000);
    const stand = { request, endpoints };
    const group = await membership(request, endpoints);
    const { domain } = await group.project();
    const sibling = await secondProject(stand, group);
    await createRole(stand, group, sibling, "operator", [
      { resource: "project.data", action: Action.Write },
    ]);
    const member = await memberSession(request, endpoints);
    const stranger = await memberSession(request, endpoints);
    await group.invite(member.user.email!, "org", "member");
    const refuse = async (
      key: "grantAccess" | "changeRole",
      input: { userId: string; domain: string; role: string },
      code: string,
      field: string,
    ) => {
      const before = await organizationState(stand, group.id);
      const action = key === "grantAccess" ? A.GrantAccess : A.ChangeRole;
      const result = await group.update({ members: [{ action, [key]: input }] });
      expect(result.organization).toBeNull();
      expect(result.userErrors).toMatchObject([
        { code, field: ["operations", "members", "0", key, field] },
      ]);
      expect(result.operationResults).toMatchObject([
        { applied: false, entityId: null, member: null, errors: [{ code }] },
      ]);
      expect(await organizationState(stand, group.id)).toEqual(before);
    };
    const userId = member.user.id;
    await refuse("grantAccess", { userId, domain, role: "operator" }, "ROLE_NOT_FOUND", "role");
    await refuse(
      "grantAccess",
      { userId: stranger.user.id, domain, role: "viewer" },
      "MEMBER_NOT_FOUND",
      "userId",
    );
    await refuse("changeRole", { userId, domain, role: "viewer" }, "MEMBER_NOT_FOUND", "userId");
    await group.apply({
      members: [{ action: A.GrantAccess, grantAccess: { userId, domain, role: "viewer" } }],
    });
    await refuse("changeRole", { userId, domain, role: "operator" }, "ROLE_NOT_FOUND", "role");
    expect(
      await allowed(stand, group, member, domain, "project.data", Action.Read),
      "a role of the sibling project must not take effect",
    ).toBe(false);
  },
);

zaytraTest(
  {
    sc: ["SC-v9km", "SC-a2wr", "SC-z8qy", "SC-n4ub", "SC-y5ne"],
    surface: "Mutation.organizationUpdate",
    aspects: ["auth-forbidden", "happy-path"],
    title: "a member manager cannot hand out a role stronger than their own",
  },
  async ({ request, endpoints }) => {
    test.setTimeout(60_000);
    const stand = { request, endpoints };
    const group = await membership(request, endpoints);
    const { domain } = await group.project();
    const manager = await delegate(
      stand,
      group,
      [{ resource: "org.members", action: Action.Write }],
      { domain, role: "manager" },
    );
    const member = await memberSession(request, endpoints);
    const stranger = await memberSession(request, endpoints);
    await group.invite(member.user.email!, "org", "member");
    const userId = member.user.id;
    const before = await organizationState(stand, group.id);
    const email = stranger.user.email!;
    for (const { operation, field } of [
      {
        operation: { action: A.GrantAccess, grantAccess: { userId, domain, role: "admin" } },
        field: ["grantAccess", "role"],
      },
      {
        operation: { action: A.ChangeRole, changeRole: { userId, domain: "org", role: "admin" } },
        field: ["changeRole", "role"],
      },
      {
        operation: {
          action: A.Invite,
          invite: {
            email,
            roles: [
              { domain, role: "viewer" },
              { domain: "org", role: "admin" },
            ],
          },
        },
        field: ["invite", "roles", "1", "role"],
      },
      {
        operation: {
          action: A.Invite,
          invite: {
            email,
            roles: [
              { domain: "org", role: "member" },
              { domain, role: "admin" },
            ],
          },
        },
        field: ["invite", "roles", "1", "role"],
      },
    ]) {
      const refused = await group.update({ members: [operation] }, manager.scope);
      expect(refused.userErrors).toMatchObject([
        { code: "FORBIDDEN", field: ["operations", "members", "0", ...field] },
      ]);
      expect(refused.operationResults).toMatchObject([
        { applied: false, entityId: null, member: null },
      ]);
      expect(await organizationState(stand, group.id)).toEqual(before);
    }
    expect(await allowed(stand, group, member, domain, "project.profile", Action.Read)).toBe(false);

    const [granted] = await group.apply({
      members: [{ action: A.GrantAccess, grantAccess: { userId, domain, role: "admin" } }],
    });
    expect(granted).toMatchObject({
      applied: true,
      member: { role: "admin", user: { id: userId }, grantedBy: { id: group.owner.user.id } },
    });
    expect(await allowed(stand, group, member, domain, "project.data", Action.Admin)).toBe(true);
  },
);

zaytraTest(
  {
    sc: ["SC-ma13", "SC-ma14", "SC-ma17", "SC-ma20"],
    surface: "Mutation.organizationUpdate",
    aspects: ["happy-path", "tenant-isolation"],
    title: "access is revoked in one domain and never in another project or tenant",
  },
  async ({ request, endpoints }) => {
    test.setTimeout(60_000);
    const stand = { request, endpoints };
    const group = await membership(request, endpoints);
    const foreign = await membership(request, endpoints);
    const { domain } = await group.project();
    const foreignDomain = (await foreign.project()).domain;
    const sibling = await secondProject(stand, group);
    const both = await memberSession(request, endpoints);
    const single = await memberSession(request, endpoints);
    await group.apply({
      members: [
        {
          action: A.Invite,
          invite: {
            email: both.user.email!,
            roles: [domain, sibling].map((scope) => ({ domain: scope, role: "viewer" })),
          },
        },
        {
          action: A.Invite,
          invite: { email: single.user.email!, roles: [{ domain, role: "viewer" }] },
        },
      ],
    });
    // The same person holds access in the other tenant, which the command must not reach.
    await foreign.invite(single.user.email!, foreignDomain, "viewer");
    const refuse = async (userId: string, scope: string) => {
      const before = await organizationState(stand, group.id);
      const other = await organizationState(stand, foreign.id);
      const result = await group.update({
        members: [{ action: A.RemoveAccess, removeAccess: { userId, domain: scope } }],
      });
      expect(result.userErrors).toMatchObject([
        { code: "NOT_FOUND", field: ["operations", "members", "0", "removeAccess", "domain"] },
      ]);
      expect(result.operationResults).toMatchObject([{ applied: false, entityId: null }]);
      expect(await organizationState(stand, group.id)).toEqual(before);
      expect(await organizationState(stand, foreign.id)).toEqual(other);
    };
    await refuse(single.user.id, sibling);
    await refuse(single.user.id, foreignDomain);
    const reads = (scope: string) =>
      allowed(stand, group, both, scope, "project.profile", Action.Read);
    expect(await reads(domain)).toBe(true);
    const before = await organizationState(stand, group.id);
    const removed = await inWindow(0, () => group.revoke(both.user.id, domain));
    expect(removed).toMatchObject({ applied: true, errors: [] });
    const after = await organizationState(stand, group.id);
    const revoked = parseGlobalId(removed.entityId!).id;
    expect(before.assignments.map((row) => row.id)).toContain(revoked);
    expect(after.assignments).toEqual(before.assignments.filter((row) => row.id !== revoked));
    expect(after.memberships).toEqual(before.memberships);
    expect(after.roles).toEqual(before.roles);
    expect(await reads(domain)).toBe(false);
    expect(await reads(sibling)).toBe(true);
    // The next window makes it a new command, not a repeat of the first one.
    await inWindow(1, () => refuse(both.user.id, domain));
    expect(await reads(sibling)).toBe(true);
  },
);

zaytraTest(
  {
    sc: ["SC-mi11", "SC-mi13", "SC-mi15", "SC-mi22"],
    surface: "Mutation.organizationUpdate",
    aspect: "happy-path",
    title: "an invitation finds the account in any letter case and grants every requested role",
  },
  async ({ request, endpoints }) => {
    const stand = { request, endpoints };
    const group = await membership(request, endpoints);
    const { domain } = await group.project();
    const admin = await memberSession(request, endpoints);
    const invited = await memberSession(request, endpoints);
    await group.invite(admin.user.email!, "org", "admin");
    // Nobody can hand out a permission of the project that they do not have themselves.
    await group.apply({
      members: [
        {
          action: A.GrantAccess,
          grantAccess: { userId: admin.user.id, domain, role: "admin" },
        },
      ],
    });
    const result = await group.update(
      {
        members: [
          {
            action: A.Invite,
            invite: {
              email: invited.user.email!.toUpperCase(),
              roles: [
                { domain: "org", role: "member" },
                { domain, role: "manager" },
              ],
            },
          },
        ],
      },
      inOrganization(group, admin),
    );
    expect(result.userErrors).toEqual([]);
    expect(result.operationResults).toMatchObject([
      {
        applied: true,
        errors: [],
        member: {
          role: "member",
          user: { id: invited.user.id },
          grantedBy: { id: admin.user.id },
        },
      },
    ]);
    expect(
      (await group.project()).members.filter((row) => row.user.id === invited.user.id),
    ).toMatchObject([{ role: "manager" }]);
    const adminId = parseGlobalId(admin.user.id).id;
    expect(
      await query(
        endpoints.databases.business,
        "SELECT id,invited_by,is_owner FROM iam.organization_member WHERE organization_id=$1 AND user_id=$2",
        [parseGlobalId(group.id).id, parseGlobalId(invited.user.id).id],
      ),
    ).toEqual([
      {
        id: parseGlobalId(result.operationResults[0]!.entityId!).id,
        invited_by: adminId,
        is_owner: false,
      },
    ]);
    const granted = assignmentsOf(await organizationState(stand, group.id), invited);
    expect(granted.map((row) => row.domain).sort()).toEqual(["org", domain].sort());
    expect(granted.every((row) => row.granted_by === adminId)).toBe(true);
  },
);

zaytraTest(
  {
    sc: ["SC-mi12", "SC-mi14", "SC-mi16", "SC-mi17"],
    surface: "Mutation.organizationUpdate",
    aspects: ["validation", "auth-forbidden"],
    title: "a refused invitation creates neither a membership nor a part of its roles",
  },
  async ({ request, endpoints }) => {
    test.setTimeout(60_000);
    const stand = { request, endpoints };
    const group = await membership(request, endpoints);
    const { domain } = await group.project();
    const projectAdmin = await memberSession(request, endpoints);
    await group.invite(projectAdmin.user.email!, domain, "admin");
    const verified = (await memberSession(request, endpoints)).user.email!;
    const unverified = (await session(request, endpoints)).user.email!;
    const viewer = { domain, role: "viewer" };
    const orgMember = { domain: "org", role: "member" };
    const before = await organizationState(stand, group.id);
    for (const { email, roles, code, field, headers } of [
      {
        email: `${randomUUID()}@example.test`,
        roles: [viewer],
        code: "USER_NOT_FOUND",
        field: ["invite", "email"],
      },
      { email: unverified, roles: [viewer], code: "USER_NOT_FOUND", field: ["invite", "email"] },
      {
        email: verified,
        roles: [orgMember, { domain: "project:" + randomUUID(), role: "viewer" }],
        code: "NOT_FOUND",
        field: ["invite", "roles", "1", "domain"],
      },
      {
        email: verified,
        roles: [viewer, { domain, role: "manager" }],
        code: "DUPLICATE_DOMAIN",
        field: ["invite", "roles", "1", "domain"],
      },
      {
        email: verified,
        roles: [viewer, viewer],
        code: "DUPLICATE_DOMAIN",
        field: ["invite", "roles", "1", "domain"],
      },
      {
        email: verified,
        roles: [viewer],
        code: "FORBIDDEN",
        field: ["invite"],
        headers: inOrganization(group, projectAdmin),
      },
    ]) {
      const refused = await group.update(
        { members: [{ action: A.Invite, invite: { email, roles } }] },
        headers,
      );
      expect(refused.userErrors).toMatchObject([
        { code, field: ["operations", "members", "0", ...field] },
      ]);
      expect(refused.operationResults).toMatchObject([
        { applied: false, entityId: null, member: null, errors: [{ code }] },
      ]);
      expect(await organizationState(stand, group.id)).toEqual(before);
    }
  },
);

zaytraTest(
  {
    sc: ["SC-mi20", "SC-mi21"],
    surface: "Mutation.organizationUpdate",
    aspect: "error",
    title: "a repeated or competing invitation never rewrites the access of a member",
  },
  async ({ request, endpoints }) => {
    test.setTimeout(60_000);
    const stand = { request, endpoints };
    const group = await membership(request, endpoints);
    const { domain } = await group.project();
    const admin = await memberSession(request, endpoints);
    const member = await memberSession(request, endpoints);
    const contested = await memberSession(request, endpoints);
    await group.invite(admin.user.email!, "org", "admin");
    const again = {
      members: [
        {
          action: A.Invite,
          invite: { email: member.user.email!, roles: [{ domain: "org", role: "member" }] },
        },
      ],
    };
    const refuse = async () => {
      const before = await organizationState(stand, group.id);
      const refused = await group.update(again);
      expect(refused.userErrors).toMatchObject([
        { code: "USER_ALREADY_MEMBER", field: ["operations", "members", "0", "invite", "email"] },
      ]);
      expect(refused.operationResults).toMatchObject([{ applied: false, member: null }]);
      expect(await organizationState(stand, group.id)).toEqual(before);
    };
    await inWindow(0, () => group.apply(again));
    await inWindow(1, refuse);
    await group.revoke(member.user.id, "org");
    await inWindow(2, refuse);

    const email = contested.user.email!;
    const invitations = [
      { headers: group.owner.headers, roles: [{ domain: "org", role: "member" }] },
      {
        headers: inOrganization(group, admin),
        roles: [
          { domain: "org", role: "admin" },
          { domain, role: "viewer" },
        ],
      },
    ];
    const outcomes = await Promise.all(
      invitations.map(({ headers, roles }) =>
        group.update({ members: [{ action: A.Invite, invite: { email, roles } }] }, headers),
      ),
    );
    const winner = outcomes.findIndex((outcome) => outcome.operationResults[0]?.applied);
    expect(outcomes.filter((outcome) => outcome.operationResults[0]?.applied)).toHaveLength(1);
    expect(outcomes[1 - winner]!.userErrors).toMatchObject([{ code: "USER_ALREADY_MEMBER" }]);
    const state = await organizationState(stand, group.id);
    const userId = parseGlobalId(contested.user.id).id;
    expect(state.memberships.filter((row) => row.user_id === userId)).toHaveLength(1);
    const names = new Map(state.roles.map((row) => [row.id, row.name]));
    expect(
      assignmentsOf(state, contested)
        .map((row) => `${row.domain}/${names.get(row.role_id)}`)
        .sort(),
    ).toEqual(invitations[winner]!.roles.map((role) => `${role.domain}/${role.role}`).sort());
  },
);

zaytraTest(
  {
    sc: ["SC-mr11", "SC-mr12", "SC-mr20"],
    surface: "Mutation.organizationUpdate",
    aspects: ["happy-path", "auth-forbidden", "tenant-isolation"],
    title: "only a member administrator removes a membership and only in their own organization",
  },
  async ({ request, endpoints }) => {
    test.setTimeout(60_000);
    const stand = { request, endpoints };
    const group = await membership(request, endpoints);
    const { domain } = await group.project();
    const inviter = await delegate(stand, group, [
      { resource: "org.members", action: Action.Write },
    ]);
    const admin = await memberSession(request, endpoints);
    const target = await memberSession(request, endpoints);
    await group.apply({
      members: [
        {
          action: A.Invite,
          invite: { email: admin.user.email!, roles: [{ domain: "org", role: "admin" }] },
        },
        {
          action: A.Invite,
          invite: {
            email: target.user.email!,
            roles: [
              { domain: "org", role: "member" },
              { domain, role: "viewer" },
            ],
          },
        },
      ],
    });
    const remove = { members: [{ action: A.Remove, remove: { userId: target.user.id } }] };
    const before = await organizationState(stand, group.id);
    const denied = await group.update(remove, inviter.scope);
    expect(denied.userErrors).toMatchObject([
      { code: "FORBIDDEN", field: ["operations", "members", "0", "remove"] },
    ]);
    expect(await organizationState(stand, group.id)).toEqual(before);

    const removed = await group.update(remove, inOrganization(group, admin));
    expect(removed.userErrors).toEqual([]);
    expect(removed.operationResults).toMatchObject([{ applied: true, errors: [], member: null }]);
    const after = await organizationState(stand, group.id);
    const membershipId = parseGlobalId(removed.operationResults[0]!.entityId!).id;
    expect(after.memberships).toEqual(before.memberships.filter((row) => row.id !== membershipId));
    expect(assignmentsOf(before, target)).toHaveLength(2);
    expect(after.assignments).toEqual(
      before.assignments.filter((row) => row.user_id !== parseGlobalId(target.user.id).id),
    );

    // The target owns another organization, where the same user keeps every role.
    const own = await organizationState(stand, target.organizationId);
    const missing = await group.update(remove, group.owner.headers);
    expect(missing.userErrors).toMatchObject([
      { code: "NOT_FOUND", field: ["operations", "members", "0", "remove", "userId"] },
    ]);
    expect(missing.operationResults).toMatchObject([{ applied: false, entityId: null }]);
    expect(await organizationState(stand, group.id)).toEqual(after);
    expect(await organizationState(stand, target.organizationId)).toEqual(own);
  },
);

zaytraTest(
  {
    sc: "SC-mc20",
    surface: "Mutation.organizationUpdate",
    aspect: "happy-path",
    title: "a changed role returns the final assignment and authorizes at once",
  },
  async ({ request, endpoints }) => {
    const stand = { request, endpoints };
    const group = await membership(request, endpoints);
    const { domain } = await group.project();
    const member = await memberSession(request, endpoints);
    const invited = await group.invite(member.user.email!, domain, "viewer");
    const decisions = async () =>
      Promise.all(
        (
          [
            ["project.profile", Action.Read],
            ["project.profile", Action.Write],
            ["project.data", Action.Write],
            ["project.data", Action.Admin],
            ["project.members", Action.Read],
          ] as const
        ).map(([resource, action]) => allowed(stand, group, member, domain, resource, action)),
      );
    expect(await decisions()).toEqual([true, false, false, false, false]);
    const [changed] = await group.apply({
      members: [
        {
          action: A.ChangeRole,
          changeRole: { userId: member.user.id, domain, role: "manager" },
        },
      ],
    });
    expect(changed).toMatchObject({
      applied: true,
      entityId: invited.member!.id,
      member: { id: invited.member!.id, role: "manager", user: { id: member.user.id } },
      errors: [],
    });
    expect(await decisions()).toEqual([true, true, true, false, false]);
  },
);

zaytraTest(
  {
    sc: ["SC-rc13", "SC-rc14", "SC-t9kf", "SC-rc16", "SC-rc17", "SC-rd13", "SC-rd14", "SC-ru13"],
    surface: "Mutation.organizationUpdate",
    aspects: ["validation", "tenant-isolation"],
    title: "custom roles stay inside their domain and never touch system or foreign roles",
  },
  async ({ request, endpoints }) => {
    test.setTimeout(60_000);
    const stand = { request, endpoints };
    const group = await membership(request, endpoints);
    const foreign = await membership(request, endpoints);
    const { domain } = await group.project();
    const foreignDomain = (await foreign.project()).domain;
    const sibling = await secondProject(stand, group);
    const data = { resource: "project.data", action: Action.Read };
    const profile = { resource: "org.profile", action: Action.Read };
    const operator = await createRole(stand, group, domain, "operator", [data]);
    const foreignRole = await createRole(stand, foreign, "org", "auditor", [profile]);
    const create = (scope: string, name: string, permissions: Permission[]) => ({
      action: R.Create,
      create: { domain: scope, name, displayName: name, permissions },
    });
    const refuse = async (
      operation: NonNullable<OrganizationUpdateInput["roles"]>[number],
      code: string,
      field: string[],
    ) => {
      const own = await organizationState(stand, group.id);
      const other = await organizationState(stand, foreign.id);
      const refused = await changeRoles(stand, group.id, [operation], group.owner.headers);
      expect(refused.userErrors).toMatchObject([
        { code, field: ["operations", "roles", "0", ...field] },
      ]);
      for (const result of refused.operationResults) {
        expect(result).toMatchObject({
          applied: false,
          entityId: null,
          role: null,
          errors: [{ code }],
        });
      }
      expect(await organizationState(stand, group.id)).toEqual(own);
      expect(await organizationState(stand, foreign.id)).toEqual(other);
    };
    for (const name of ["data editor", "Editor"]) {
      await refuse(create(domain, name, [data]), "INVALID_INPUT", ["create", "name"]);
    }
    await refuse(create(foreignDomain, "visitor", [data]), "INVALID_INPUT", ["create", "domain"]);
    const mismatch = ["create", "permissions", "0", "resource"];
    await refuse(create(domain, "visitor", [profile]), "INVALID_INPUT", mismatch);
    await refuse(create("org", "visitor", [data]), "INVALID_INPUT", mismatch);
    await refuse(
      create(domain, "operator", [{ resource: "project.data", action: Action.Admin }]),
      "DUPLICATE",
      ["create", "name"],
    );
    await refuse({ action: R.Delete, delete: { roleId: foreignRole } }, "NOT_FOUND", [
      "delete",
      "roleId",
    ]);

    const catalog = async () => {
      const { organization, currentProject } = await graphql(
        request,
        endpoints.gateway,
        AccessRolesDocument,
        { id: group.id },
        group.owner.headers,
      );
      return [...organization!.membership.roles, ...currentProject!.membership.roles];
    };
    const roles = await catalog();
    const system = roles.filter((role) => role.isSystem);
    expect(system.map((role) => role.name).sort()).toEqual(
      ["admin", "admin", "manager", "member", "viewer"].sort(),
    );
    for (const { id: roleId } of system) {
      await refuse({ action: R.Delete, delete: { roleId } }, "SYSTEM_ROLE", ["delete", "roleId"]);
      await refuse(
        {
          action: R.Update,
          update: { roleId, operations: { displayName: "Seized", permissions: [] } },
        },
        "SYSTEM_ROLE",
        ["update", "roleId"],
      );
    }
    expect(await catalog()).toEqual(roles);

    const twin = await createRole(stand, group, sibling, "operator", [
      { resource: "project.apps", action: Action.Write },
    ]);
    expect(twin).not.toBe(operator);
    const state = await organizationState(stand, group.id);
    expect(
      state.roles
        .filter((row) => row.name === "operator")
        .map((row) => [row.domain, row.permissions])
        .sort(),
    ).toEqual(
      [
        [domain, ["project.data:read"]],
        [sibling, ["project.apps:write"]],
      ].sort(),
    );
  },
);

zaytraTest(
  {
    sc: ["SC-rc15", "SC-ru17", "SC-rd11", "SC-rd12"],
    surface: "Mutation.organizationUpdate",
    aspects: ["auth-forbidden", "happy-path"],
    title: "a role editor can neither exceed their own permissions nor delete a role",
  },
  async ({ request, endpoints }) => {
    test.setTimeout(60_000);
    const stand = { request, endpoints };
    const group = await membership(request, endpoints);
    const editor = await delegate(stand, group, [{ resource: "org.roles", action: Action.Write }]);
    const admin = await memberSession(request, endpoints);
    await group.invite(admin.user.email!, "org", "admin");
    const profile = { resource: "org.profile", action: Action.Read };
    const escalation = { resource: "org.members", action: Action.Admin };
    const submit = (operation: NonNullable<OrganizationUpdateInput["roles"]>[number]) =>
      changeRoles(stand, group.id, [operation], editor.scope);

    // The editor does manage roles within their own permissions.
    const created = await submit({
      action: R.Create,
      create: { domain: "org", name: "reader", displayName: "Reader", permissions: [profile] },
    });
    expect(created.userErrors).toEqual([]);
    const roleId = created.operationResults[0]!.entityId!;
    const before = await organizationState(stand, group.id);
    for (const { operation, field } of [
      {
        operation: {
          action: R.Create,
          create: {
            domain: "org",
            name: "escalated",
            displayName: "Escalated",
            permissions: [profile, escalation],
          },
        },
        field: ["create", "permissions", "1"],
      },
      {
        operation: {
          action: R.Update,
          update: {
            roleId,
            operations: { displayName: "Escalated", permissions: [profile, escalation] },
          },
        },
        field: ["update", "operations", "permissions", "1"],
      },
      { operation: { action: R.Delete, delete: { roleId } }, field: ["delete"] },
    ]) {
      const refused = await submit(operation);
      expect(refused.userErrors).toMatchObject([
        { code: "FORBIDDEN", field: ["operations", "roles", "0", ...field] },
      ]);
      expect(refused.operationResults).toMatchObject([
        { applied: false, entityId: null, role: null },
      ]);
      expect(await organizationState(stand, group.id)).toEqual(before);
    }

    const removed = await changeRoles(
      stand,
      group.id,
      [{ action: R.Delete, delete: { roleId } }],
      inOrganization(group, admin),
    );
    expect(removed.userErrors).toEqual([]);
    expect(removed.operationResults).toMatchObject([{ applied: true, entityId: roleId }]);
    expect((await organizationState(stand, group.id)).roles).toEqual(
      before.roles.filter((row) => row.id !== parseGlobalId(roleId).id),
    );
  },
);

zaytraTest(
  {
    sc: ["SC-rc18", "SC-ru14", "SC-ru15", "SC-ru16", "SC-ru19", "SC-ru20", "SC-ru21"],
    surfaces: ["Mutation.organizationUpdate", "Query.organization", "Query.authorizationCheck"],
    aspects: ["happy-path", "idempotency"],
    title: "an assigned member follows every committed change of a custom role",
  },
  async ({ request, endpoints }) => {
    test.setTimeout(60_000);
    const stand = { request, endpoints };
    const group = await membership(request, endpoints);
    const { domain } = await group.project();
    const roleId = await createRole(
      stand,
      group,
      domain,
      "operator",
      [
        { resource: "project.data", action: Action.Write },
        { resource: "project.apps", action: Action.Read },
      ],
      "Runs the project",
    );
    const member = await memberSession(request, endpoints);
    await group.invite(member.user.email!, domain, "operator");
    const read = async () => {
      const { currentProject } = await graphql(
        request,
        endpoints.gateway,
        AccessRolesDocument,
        { id: group.id },
        group.owner.headers,
      );
      return currentProject!.membership.roles.find((role) => role.id === roleId)!;
    };
    /** [data:write, data:read, apps:read] of the member in the project. */
    const decisions = () =>
      Promise.all(
        (
          [
            ["project.data", Action.Write],
            ["project.data", Action.Read],
            ["project.apps", Action.Read],
          ] as const
        ).map(([resource, action]) => allowed(stand, group, member, domain, resource, action)),
      );
    const update = (
      operations: NonNullable<
        NonNullable<OrganizationUpdateInput["roles"]>[number]["update"]
      >["operations"],
    ) =>
      changeRoles(
        stand,
        group.id,
        [{ action: R.Update, update: { roleId, operations } }],
        group.owner.headers,
      );
    const created = await read();
    expect(created).toMatchObject({
      domain,
      name: "operator",
      displayName: "operator",
      description: "Runs the project",
      isSystem: false,
    });
    expect(created.permissions).toHaveLength(2);
    expect(created.permissions).toEqual(
      expect.arrayContaining([
        { resource: "project.data", actions: ["write"] },
        { resource: "project.apps", actions: ["read"] },
      ]),
    );
    expect(await decisions()).toEqual([true, true, true]);
    const { assignments } = await organizationState(stand, group.id);

    const renamed = await update({ displayName: "Operator" });
    expect(renamed.userErrors).toEqual([]);
    expect(renamed.operationResults).toMatchObject([
      { applied: true, entityId: roleId, role: { id: roleId, displayName: "Operator" } },
    ]);
    expect(await read()).toEqual({ ...created, displayName: "Operator" });
    expect(await decisions()).toEqual([true, true, true]);

    const beforeRepeat = await organizationState(stand, group.id);
    const unchanged = await update({
      displayName: "Operator",
      description: "Runs the project",
      permissions: [
        { resource: "project.data", action: Action.Write },
        { resource: "project.apps", action: Action.Read },
      ],
    });
    expect(unchanged.userErrors).toEqual([]);
    expect(unchanged.operationResults).toMatchObject([
      { applied: false, entityId: roleId, role: { id: roleId, displayName: "Operator" } },
    ]);
    expect((await organizationState(stand, group.id)).roles).toEqual(beforeRepeat.roles);

    const permissions = [{ resource: "project.data", action: Action.Read }];
    const replaced = await inWindow(0, () => update({ permissions }));
    expect(replaced.userErrors).toEqual([]);
    expect(replaced.operationResults).toMatchObject([
      { applied: true, entityId: roleId, role: { id: roleId }, errors: [] },
    ]);
    expect(await decisions()).toEqual([false, true, false]);
    const committed = await organizationState(stand, group.id);
    expect(await inWindow(0, () => update({ permissions }))).toEqual(replaced);
    expect(await organizationState(stand, group.id)).toEqual(committed);
    expect((await read()).permissions).toEqual([{ resource: "project.data", actions: ["read"] }]);

    const cleared = await update({ permissions: [] });
    expect(cleared.userErrors).toEqual([]);
    expect(await read()).toMatchObject({ id: roleId, displayName: "Operator", permissions: [] });
    expect(await decisions()).toEqual([false, false, false]);
    expect((await organizationState(stand, group.id)).assignments).toEqual(assignments);
  },
);

zaytraTest(
  {
    sc: ["SC-b3aq", "SC-u2rv"],
    surface: "Mutation.organizationUpdate",
    aspect: "validation",
    title: "a null description changes nothing and a foreign resource refuses the whole update",
  },
  async ({ request, endpoints }) => {
    const stand = { request, endpoints };
    const group = await membership(request, endpoints);
    const { domain } = await group.project();
    const roleId = await createRole(
      stand,
      group,
      domain,
      "operator",
      [{ resource: "project.data", action: Action.Read }],
      "Runs the project",
    );
    const id = parseGlobalId(roleId).id;
    const stored = async () =>
      (await organizationState(stand, group.id)).roles.find((row) => row.id === id)!;
    const update = (operations: {
      displayName?: string;
      description?: string | null;
      permissions?: Permission[];
    }) =>
      changeRoles(
        stand,
        group.id,
        [{ action: R.Update, update: { roleId, operations } }],
        group.owner.headers,
      );
    for (const operations of [
      { displayName: "Operator" },
      { displayName: "Chief operator", description: null },
    ]) {
      expect((await update(operations)).userErrors).toEqual([]);
      expect(await stored()).toMatchObject({
        display_name: operations.displayName,
        description: "Runs the project",
      });
    }
    expect((await update({ description: "" })).userErrors).toEqual([]);
    const before = await stored();
    expect(before).toMatchObject({ display_name: "Chief operator", description: "" });
    const refused = await update({
      displayName: "Seized",
      permissions: [{ resource: "org.members", action: Action.Read }],
    });
    expect(refused.userErrors).toMatchObject([
      {
        code: "INVALID_INPUT",
        field: ["operations", "roles", "0", "update", "operations", "permissions", "0", "resource"],
      },
    ]);
    expect(await stored()).toEqual(before);
  },
);

zaytraTest(
  {
    sc: ["SC-p8lc", "SC-n7em"],
    surface: "Mutation.organizationUpdate",
    aspect: "error",
    title: "competing role commands commit one creation and never revive a deleted role",
  },
  async ({ request, endpoints }) => {
    const stand = { request, endpoints };
    const group = await membership(request, endpoints);
    const { domain } = await group.project();
    const submit = (operation: NonNullable<OrganizationUpdateInput["roles"]>[number]) =>
      changeRoles(stand, group.id, [operation], group.owner.headers);
    const resources = ["project.data", "project.apps"];
    const created = await Promise.all(
      resources.map((resource) =>
        submit({
          action: R.Create,
          create: {
            domain,
            name: "operator",
            displayName: "Operator",
            permissions: [{ resource, action: Action.Read }],
          },
        }),
      ),
    );
    const winner = created.findIndex((result) => result.operationResults[0]?.applied);
    expect(created.filter((result) => result.operationResults[0]?.applied)).toHaveLength(1);
    expect(created[1 - winner]!.userErrors).toMatchObject([
      { code: "DUPLICATE", field: ["operations", "roles", "0", "create", "name"] },
    ]);
    const roleId = created[winner]!.operationResults[0]!.entityId!;
    const id = parseGlobalId(roleId).id;
    const operators = async () =>
      (await organizationState(stand, group.id)).roles.filter((row) => row.name === "operator");
    expect(await operators()).toMatchObject([{ id, permissions: [resources[winner] + ":read"] }]);

    const [updated, deleted] = await Promise.all([
      submit({
        action: R.Update,
        update: {
          roleId,
          operations: { permissions: [{ resource: "project.data", action: Action.Admin }] },
        },
      }),
      submit({ action: R.Delete, delete: { roleId } }),
    ]);
    expect(deleted.userErrors).toEqual([]);
    expect(deleted.operationResults).toMatchObject([{ applied: true, entityId: roleId }]);
    if (!updated.operationResults[0]?.applied) {
      expect(updated.userErrors).toMatchObject([
        { code: "NOT_FOUND", field: ["operations", "roles", "0", "update", "roleId"] },
      ]);
    }
    expect(await operators()).toEqual([]);
    expect(
      await query(
        endpoints.databases.business,
        "SELECT resource,action FROM iam.role_permission WHERE role_id=$1",
        [id],
      ),
    ).toEqual([]);
  },
);

zaytraTest(
  {
    sc: ["SC-ou12", "SC-ou15", "SC-ou16", "SC-ou28", "SC-j4q8", "SC-b7mx"],
    surface: "Mutation.organizationUpdate",
    aspects: ["validation", "tenant-isolation"],
    title: "an invalid profile, member payload or foreign target changes nothing",
  },
  async ({ request, endpoints }) => {
    test.setTimeout(60_000);
    const stand = { request, endpoints };
    const { business, zaytra_dbos } = endpoints.databases;
    const group = await membership(request, endpoints);
    const foreign = await session(request, endpoints);
    const { suffix } = group.owner;
    const workflows = () =>
      query(
        zaytra_dbos,
        `SELECT count(*)::int AS n FROM dbos.workflow_status
         WHERE attributes->>'zaytraOperation'='iam.organizationUpdate'`,
      );
    const own = await organizationState(stand, group.id);
    const other = await organizationState(stand, foreign.organizationId);
    const started = await workflows();
    const refuse = async (operations: OrganizationUpdateInput, code: string, field: string[]) => {
      const refused = await group.update(operations);
      expect(refused).toMatchObject({ organization: null, userErrors: [{ code, field }] });
      expect(refused.operationResults.every((result) => !result.applied)).toBe(true);
      expect(await organizationState(stand, group.id)).toEqual(own);
    };
    for (const name of ["ab", "New-acme", "new acme", "-acme", "acme-", "a".repeat(65)]) {
      const refused = await group.update({ fields: { name } });
      expect(refused.organization, name).toBeNull();
      expect(refused.userErrors[0], name).toMatchObject({
        code: "INVALID_INPUT",
        field: ["operations", "fields", "name"],
      });
    }
    await refuse({ fields: { displayName: "   " } }, "INVALID_INPUT", [
      "operations",
      "fields",
      "displayName",
    ]);
    await refuse({ fields: { displayName: "Other", logoId: "broken" } }, "INVALID_ID", [
      "operations",
      "fields",
      "logoId",
    ]);
    const grantAccess = { userId: foreign.user.id, domain: "org", role: "member" };
    const valid = { action: A.GrantAccess, grantAccess };
    for (const member of [
      { action: A.GrantAccess },
      { action: A.GrantAccess, grantAccess, changeRole: grantAccess },
    ]) {
      await refuse({ members: [valid, member] }, "INVALID_INPUT", ["operations", "members", "1"]);
    }
    await refuse({}, "INVALID_INPUT", ["operations"]);
    expect(await workflows(), "an invalid shape must not start a workflow").toEqual(started);

    const { organizationUpdate: crossTenant } = await graphql(
      request,
      endpoints.gateway,
      UpdateMembersDocument,
      { id: foreign.organizationId, operations: { fields: { displayName: "Taken over" } } },
      group.owner.headers,
    );
    expect(crossTenant).toMatchObject({
      organization: null,
      userErrors: [{ code: "NOT_FOUND", field: ["organizationId"] }],
    });
    expect(await organizationState(stand, foreign.organizationId)).toEqual(other);
    const missing = await graphql(
      request,
      endpoints.gateway,
      UpdateMembersDocument,
      {
        id: encodeGlobalIdByType(randomUUID(), GlobalIdEntity.Organization),
        operations: { fields: { displayName: "Taken over" } },
      },
      group.owner.headers,
    );
    expect(missing.organizationUpdate, "a missing organization answers alike").toEqual(crossTenant);

    const retired = `retired-${suffix}`;
    await query(
      business,
      `INSERT INTO iam.organization(name,display_name,lifecycle_state,deleted_at)
       VALUES ($1,'Retired','PURGED',now())`,
      [retired],
    );
    await refuse({ fields: { name: retired } }, "CONFLICT", ["operations", "fields", "name"]);

    const name = `new-acme-42-${suffix}`;
    await group.apply({ fields: { name } });
    expect((await organizationState(stand, group.id)).profile).toMatchObject([{ name }]);
  },
);

zaytraTest(
  {
    sc: ["SC-ou13", "SC-ou14", "SC-ou17", "SC-ou18", "SC-ou19"],
    surface: "Mutation.organizationUpdate",
    aspects: ["happy-path", "tenant-isolation", "auth-forbidden"],
    title: "a logo is linked only from the organization's own files and by an allowed command",
  },
  async ({ request, endpoints }) => {
    test.setTimeout(120_000);
    const stand = { request, endpoints };
    const { business } = endpoints.databases;
    const group = await membership(request, endpoints);
    const foreign = await session(request, endpoints);
    const editor = await delegate(stand, group, [
      { resource: "org.profile", action: Action.Write },
    ]);
    const member = await memberSession(request, endpoints);
    await group.invite(member.user.email!, "org", "member");
    const own = await organizationFile(stand, group.id);
    const alien = await organizationFile(stand, foreign.organizationId);
    const references = () =>
      query(
        business,
        `SELECT file_id,service,entity_type,entity_id,role FROM media.file_back_refs
         WHERE file_id=ANY($1) ORDER BY file_id`,
        [[own.id, alien.id]],
      );
    const attachments = () =>
      query(
        business,
        `SELECT attachment_id,file_id,released_by FROM media.logo_attachment
         WHERE organization_id=$1 ORDER BY attachment_id`,
        [parseGlobalId(group.id).id],
      );
    const profile = async () => (await organizationState(stand, group.id)).profile[0]!;

    const initial = await organizationState(stand, group.id);
    const denied = await group.update(
      {
        fields: { logoId: own.logoId },
        members: [{ action: A.Remove, remove: { userId: member.user.id } }],
      },
      editor.scope,
    );
    expect(denied.userErrors).toMatchObject([
      { code: "FORBIDDEN", field: ["operations", "members", "0", "remove"] },
    ]);
    expect(denied.operationResults.map((result) => result.errors[0]?.code)).toEqual([
      "BATCH_SKIPPED",
      "FORBIDDEN",
    ]);
    expect(await organizationState(stand, group.id)).toEqual(initial);
    expect(await references()).toEqual([]);
    expect(await attachments()).toEqual([]);

    await group.apply({ fields: { logoId: own.logoId } });
    const link = {
      file_id: own.id,
      service: "iam",
      entity_type: "organization",
      entity_id: parseGlobalId(group.id).id,
      role: "logo",
    };
    expect((await profile()).logo_id).toBe(own.id);
    expect(await references()).toEqual([link]);

    const linked = await organizationState(stand, group.id);
    const foreignLogo = await group.update({ fields: { logoId: alien.logoId } });
    expect(foreignLogo).toMatchObject({
      organization: null,
      userErrors: [{ code: "MEDIA_FILE_FORBIDDEN", field: ["operations", "fields", "logoId"] }],
    });
    expect(await organizationState(stand, group.id)).toEqual(linked);
    expect(await references()).toEqual([link]);

    const attached = await attachments();
    await group.apply({ fields: { logoId: own.logoId, displayName: "Same logo" } });
    expect(await profile()).toMatchObject({ logo_id: own.id, display_name: "Same logo" });
    expect(await attachments()).toEqual(attached);
    expect(await references()).toEqual([link]);

    const { name } = await profile();
    await group.apply({ fields: { displayName: "  Renamed  " } });
    expect(await profile()).toMatchObject({ name, display_name: "Renamed", logo_id: own.id });

    await group.apply({ fields: { logoId: null } });
    expect(await profile()).toMatchObject({ name, display_name: "Renamed", logo_id: null });
    await expect.poll(references, DELIVERY).toEqual([]);
  },
);
