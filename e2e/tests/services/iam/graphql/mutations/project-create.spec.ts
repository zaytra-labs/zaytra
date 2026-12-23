import {
  decodeGlobalIdByType,
  encodeGlobalIdByType,
  GlobalIdEntity,
} from "@zaytra/graphql-global-id";
import { randomUUID } from "node:crypto";
import {
  OrganizationMemberOperationAction as A,
  Action,
  CreateAccessRoleDocument,
  CurrentProjectDocument,
  OrganizationCreateDocument,
  OrganizationDeleteDocument,
  ProjectCreateDocument,
  ProjectDeleteDocument,
  ProjectPageDocument,
  ProjectProfileDocument,
  ProjectsDocument,
  ProjectStatus,
  ProjectUpdateDocument,
  TimelineDocument,
  type ProjectCreateInput,
} from "../../../../../codegen/graphql.js";
import { query } from "../../../../../fixtures/database.js";
import { DELIVERY, setupDelivered } from "../../../../../fixtures/events.js";
import { graphql, graphqlResponse } from "../../../../../fixtures/graphql.js";
import { inWindow } from "../../../../../fixtures/media.js";
import { memberSession, membership } from "../../../../../fixtures/membership.js";
import { platformUser, session } from "../../../../../fixtures/session.js";
import { test } from "../../../../../fixtures/api.js";
import { expect, zaytraTest } from "../../../../../fixtures/testing.js";
import { finishedWorkflows } from "../../../../../fixtures/workflows.js";
import { projectState, withBlockedMediaInsert } from "../../../../../fixtures/project.js";

type Fixtures = Parameters<Parameters<typeof zaytraTest>[1]>[0];

async function createProject(
  { request, endpoints }: Pick<Fixtures, "request" | "endpoints">,
  input: ProjectCreateInput,
  headers: Record<string, string>,
) {
  const { projectCreate } = await graphql(
    request,
    endpoints.gateway,
    ProjectCreateDocument,
    { input },
    headers,
  );
  return projectCreate;
}

/** The operations of the creation records in the audit history of a project. */
const creationRecords = (business: string, projectId: string) =>
  query(
    business,
    `SELECT e.actor_id,o.target_type,o.target_id,o.changes FROM audit.audit_entries e
     JOIN audit.audit_operations o ON o.event_id=e.event_id
     WHERE e.aggregate_id=$1 AND e.command='projectCreate'`,
    [projectId],
  );

zaytraTest(
  {
    sc: "SC-p7l4",
    surface: "Mutation.projectCreate",
    aspect: "idempotency",
    title: "repeated creation returns the same single project",
  },
  async ({ request, endpoints }) => {
    test.setTimeout(120_000);
    const suffix = randomUUID();
    const { auth } = await platformUser(request, endpoints);
    const createdOrganization = (
      await graphql(
        request,
        endpoints.gateway,
        OrganizationCreateDocument,
        {
          input: { name: `migration-${suffix}`, displayName: "Migration" },
        },
        auth,
      )
    ).organizationCreate;
    expect(createdOrganization.userErrors).toEqual([]);
    const organizationId = createdOrganization.organization!.id;
    const headers = {
      ...auth,
      "x-organization-id": organizationId,
      "x-idempotency-key": randomUUID(),
    };
    const input = {
      organizationId,
      name: `migration-${suffix}`,
      displayName: "Migration project",
    };
    const created = (
      await graphql(request, endpoints.gateway, ProjectCreateDocument, { input }, headers)
    ).projectCreate;
    expect(created.userErrors).toEqual([]);
    expect(created.project).toMatchObject({ name: input.name, displayName: input.displayName });
    const repeated = (
      await graphql(
        request,
        endpoints.gateway,
        ProjectCreateDocument,
        { input },
        {
          ...headers,
          "x-project-name": input.name,
        },
      )
    ).projectCreate;
    expect(repeated.userErrors).toEqual([]);
    expect(repeated.project).toEqual(created.project);
    const listed = await graphql(
      request,
      endpoints.gateway,
      ProjectsDocument,
      { organizationId },
      headers,
    );
    expect(listed.projects.totalCount).toBe(1);
    expect(listed.projects.edges.map(({ node }) => node)).toEqual([created.project]);
    await expect
      .poll(
        async () => {
          const timeline = await graphql(
            request,
            endpoints.gateway,
            TimelineDocument,
            { targetId: created.project!.id },
            { ...headers, "x-project-name": input.name },
          );
          return timeline.auditEntries;
        },
        { ...DELIVERY, intervals: [100, 250, 500, 1000] },
      )
      .toMatchObject({
        totalCount: 1,
        edges: [
          {
            node: {
              action: "CREATE",
              source: { service: "iam" },
              aggregate: { id: created.project!.id },
            },
          },
        ],
      });
  },
);

zaytraTest(
  {
    sc: "SC-r2d8",
    surface: "Mutation.projectCreate",
    aspect: "validation",
    title: "invalid organization ID is a field error",
  },
  async ({ request, endpoints }) => {
    const suffix = randomUUID();
    const { auth } = await platformUser(request, endpoints);
    const response = (
      await graphqlResponse(
        request,
        endpoints.gateway,
        ProjectCreateDocument,
        {
          input: {
            organizationId: "invalid-global-id",
            name: `migration-${suffix}`,
            displayName: "Invalid",
          },
        },
        auth,
      )
    ).response;
    expect(response.status()).toBe(200);
    const body = await response.json();
    expect(body.errors).toBeUndefined();
    expect(body.data.projectCreate).toMatchObject({
      project: null,
      userErrors: [{ code: "INVALID_ID", field: ["input", "organizationId"] }],
    });
  },
);

// Only move the clock on a pending test row. IAM's scheduler, workflow,
// direct Media calls and event publication still run normally.

zaytraTest(
  {
    sc: ["SC-h2v6", "SC-h9a4"],
    surface: "Mutation.projectCreate",
    aspect: "error",
    title: "competing slugs leave one complete project and preserve the losing identity",
  },
  async ({ request, endpoints }) => {
    const [a, b] = await Promise.all([session(request, endpoints), session(request, endpoints)]);
    const identity = { name: `shared-${randomUUID()}`, displayName: "Shared" };
    const attempts = await Promise.all(
      [a, b].map((owner) =>
        graphql(
          request,
          endpoints.gateway,
          ProjectCreateDocument,
          {
            input: { organizationId: owner.organizationId, ...identity },
          },
          owner.headers,
        ),
      ),
    );
    const outcomes = attempts.map((v) => v.projectCreate);
    expect(outcomes.filter((item) => item.project)).toHaveLength(1);
    expect(outcomes.find((item) => !item.project)?.userErrors).toMatchObject([
      { code: "DUPLICATE_VALUE", field: ["input", "name"] },
    ]);
    expect(await projectState(endpoints.databases.business, identity.name)).toMatchObject({
      roles: ["admin", "manager", "viewer"],
      grants: ["admin"],
    });
    const loser = outcomes[0].project ? b : a;
    const conflict = await graphql(
      request,
      endpoints.gateway,
      ProjectUpdateDocument,
      {
        projectId: loser.project.id,
        operations: { identity },
      },
      loser.headers,
    );
    expect(conflict.projectUpdate).toMatchObject({
      project: null,
      userErrors: [{ code: "DUPLICATE_VALUE", field: ["operations", "identity", "name"] }],
    });
    const unchanged = await graphql(
      request,
      endpoints.gateway,
      CurrentProjectDocument,
      {},
      loser.headers,
    );
    expect(unchanged.currentProject).toMatchObject(loser.project);
    const denied = await graphql(
      request,
      endpoints.gateway,
      ProjectDeleteDocument,
      { projectId: a.project.id, commandKey: randomUUID() },
      b.headers,
    );
    expect(denied.projectDelete).toMatchObject({
      projectId: null,
      userErrors: [{ code: "NOT_FOUND" }],
    });
  },
);

zaytraTest(
  {
    sc: "SC-v9c4",
    surface: "Mutation.projectCreate",
    aspect: "recovery",
    title: "a failed Media provision compensates the project and its access",
  },
  async ({ request, endpoints }) => {
    const owner = await session(request, endpoints);
    const { business } = endpoints.databases;
    const input = {
      organizationId: owner.organizationId,
      name: `media-failure-${owner.suffix}`,
      displayName: "Media failure",
    };
    await query(
      business,
      "ALTER TABLE media.asset_groups ADD CONSTRAINT project_test_media_failure CHECK (owner_type <> 'project') NOT VALID",
    );
    try {
      const response = (
        await graphqlResponse(
          request,
          endpoints.gateway,
          ProjectCreateDocument,
          { input },
          owner.headers,
        )
      ).response;
      expect((await response.json()).errors).toMatchObject([
        { extensions: { code: "INTERNAL_SERVER_ERROR" } },
      ]);
      const failed = await projectState(business, input.name);
      expect(failed).toMatchObject({
        deleted_at: expect.any(Date),
        roles: [],
        grants: [],
        groups: 0,
      });
      expect(
        await query(
          business,
          "SELECT 1 FROM public.domain_events WHERE subject_id=$1 AND event_type='projectCreated'",
          [failed.id],
        ),
      ).toEqual([]);
    } finally {
      await query(
        business,
        "ALTER TABLE media.asset_groups DROP CONSTRAINT project_test_media_failure",
      );
    }
    const retried = await graphql(
      request,
      endpoints.gateway,
      ProjectCreateDocument,
      { input: { ...input, displayName: "Retry" } },
      owner.headers,
    );
    expect(retried.projectCreate.userErrors).toEqual([]);
    expect(await projectState(business, input.name)).toMatchObject({
      deleted_at: null,
      grants: ["admin"],
      groups: 1,
    });
  },
);

zaytraTest(
  {
    sc: ["SC-p8m7", "SC-m4q9"],
    surface: "Mutation.projectCreate",
    aspect: "tenant-isolation",
    title: "a project stays private until Media confirms its group",
  },
  async ({ request, endpoints }) => {
    const {
      gateway,
      databases: { business },
    } = endpoints;
    const owner = await session(request, endpoints);
    const { organizationId, headers } = owner;
    const input = { organizationId, name: `pending-${owner.suffix}`, displayName: "Pending" };
    const page = async () =>
      (await graphql(request, gateway, ProjectPageDocument, { organizationId, first: 1 }, headers))
        .projects;
    const selected = { ...headers, "x-project-name": input.name };
    const update = (projectId: string) => ({
      projectId,
      operations: { identity: { name: input.name, displayName: "Ready" } },
    });
    const call = async (action: string, params: unknown) => {
      const response = await request.post(`${endpoints.proxy}/__test/actions/call`, {
        data: { action, params, callerService: "apps" },
      });
      expect(response.status(), await response.text()).toBe(200);
      return (await response.json()).result;
    };
    const result = await withBlockedMediaInsert(
      business,
      () => graphql(request, gateway, ProjectCreateDocument, { input }, headers),
      async () => {
        const pending = await projectState(business, input.name);
        expect(pending).toMatchObject({ provisioning: true, grants: ["admin"], groups: 0 });
        expect(await page()).toMatchObject({
          edges: [{ node: { id: owner.project.id } }],
          totalCount: 1,
          pageInfo: { hasNextPage: false },
        });
        const key = { organizationId: pending.organization_id, id: pending.id };
        expect(await call("iam.getProjectByName", { name: input.name })).toEqual({ project: null });
        expect(await call("iam.getProjectById", key)).toEqual({ project: null });
        const permission = {
          domain: `project:${pending.id}`,
          resource: "project.profile",
          action: "write",
        };
        const userId = decodeGlobalIdByType(owner.user.id, GlobalIdEntity.User);
        expect(
          await call("iam.authorize", {
            organizationId: key.organizationId,
            subject: userId,
            ...permission,
          }),
        ).toMatchObject({ allowed: false });
        expect(
          await call("iam.batchAuthorize", {
            organizationId: key.organizationId,
            requests: [{ userId, ...permission }],
          }),
        ).toEqual({ results: [false] });
        const projectId = encodeGlobalIdByType(pending.id, GlobalIdEntity.Project);
        const edit = (
          await graphqlResponse(
            request,
            gateway,
            ProjectUpdateDocument,
            update(projectId),
            selected,
          )
        ).response;
        expect(edit.status()).toBe(403);
        expect((await edit.json()).errors).toMatchObject([
          { extensions: { code: "ADMIN_CONTEXT_SCOPE_INVALID" } },
        ]);
        const deleted = await graphql(
          request,
          gateway,
          ProjectDeleteDocument,
          { projectId, commandKey: randomUUID() },
          headers,
        );
        expect(deleted.projectDelete).toMatchObject({
          projectId: null,
          userErrors: [{ code: "NOT_FOUND" }],
        });
        const duplicate = await graphql(
          request,
          gateway,
          ProjectCreateDocument,
          { input: { ...input, displayName: "Competing creation" } },
          headers,
        );
        expect(duplicate.projectCreate.userErrors).toMatchObject([{ code: "DUPLICATE_VALUE" }]);
      },
    );
    const created = result.projectCreate;
    expect(created.userErrors).toEqual([]);
    expect(created.project).toMatchObject({ name: input.name, displayName: input.displayName });
    expect(await projectState(business, input.name)).toMatchObject({
      provisioning: false,
      groups: 1,
    });
    expect(await page()).toMatchObject({ totalCount: 2, pageInfo: { hasNextPage: true } });
    const updated = await graphql(
      request,
      gateway,
      ProjectUpdateDocument,
      update(created.project!.id),
      selected,
    );
    expect(updated.projectUpdate.project?.displayName).toBe("Ready");
  },
);

zaytraTest(
  {
    sc: "SC-pc12",
    surface: "Mutation.projectCreate",
    aspect: "auth-forbidden",
    title: "a creator removed during provisioning does not receive the finished project",
  },
  async ({ request, endpoints }) => {
    const { business } = endpoints.databases;
    const group = await membership(request, endpoints);
    const creator = await memberSession(request, endpoints);
    await group.invite(creator.user.email!, "org", "admin");
    const input = {
      organizationId: group.id,
      name: `removed-${group.owner.suffix}`,
      displayName: "Removed creator",
    };
    const created = await withBlockedMediaInsert(
      business,
      () =>
        createProject({ request, endpoints }, input, {
          authorization: creator.headers.authorization,
          "x-organization-id": group.id,
        }),
      async () => {
        await group.apply({
          members: [{ action: A.Remove, remove: { userId: creator.user.id } }],
        });
      },
    );
    expect(created).toEqual({ project: null, userErrors: [] });
    const state = await projectState(business, input.name);
    expect(state).toMatchObject({ provisioning: false, deleted_at: null, groups: 1 });
    const access = await query(
      business,
      `SELECT user_id FROM iam.organization_member WHERE user_id=$1 AND organization_id=$2
       UNION ALL SELECT user_id FROM iam.user_role WHERE user_id=$1 AND organization_id=$2`,
      [decodeGlobalIdByType(creator.user.id, GlobalIdEntity.User), state.organization_id],
    );
    expect(access).toEqual([]);
    expect(
      await query(
        business,
        "SELECT event_type FROM public.domain_events WHERE subject_id=$1 AND event_type='projectCreated'",
        [state.id],
      ),
    ).toHaveLength(1);
  },
);

zaytraTest(
  {
    sc: "SC-h7q2",
    surface: "Mutation.projectCreate",
    aspect: "happy-path",
    title: "an admitted project finishes provisioning behind the organization cutoff",
  },
  async ({ request, endpoints }) => {
    const owner = await session(request, endpoints);
    const { organizationId, headers } = owner;
    const { business } = endpoints.databases;
    const input = { organizationId, name: `pending-${owner.suffix}`, displayName: "Pending" };
    await query(business, "UPDATE iam.auth_user SET email_verified=true WHERE email=$1", [
      owner.user.email,
    ]);
    const removeOrganization = () =>
      graphql(
        request,
        endpoints.gateway,
        OrganizationDeleteDocument,
        { organizationId, handle: `migration-${owner.suffix}`, commandKey: randomUUID() },
        headers,
      );
    let deleting: ReturnType<typeof removeOrganization> | undefined;
    const response = await withBlockedMediaInsert(
      business,
      () =>
        graphqlResponse(request, endpoints.gateway, ProjectCreateDocument, { input }, headers).then(
          ({ response }) => response,
        ),
      async () => {
        deleting = removeOrganization();
        expect((await deleting).organizationDelete.state).toBe("PENDING_DELETION");
      },
    );
    expect((await deleting)?.organizationDelete.userErrors).toEqual([]);
    expect((await response.json()).errors).toBeUndefined();
    const state = await projectState(business, input.name);
    expect(state).toMatchObject({
      deleted_at: null,
      provisioning: false,
      groups: 1,
      grants: ["admin"],
    });
    expect(
      await query(
        business,
        "SELECT event_type FROM public.domain_events WHERE subject_id=$1 AND event_type IN ('projectCreated', 'projectDeleted')",
        [state.id],
      ),
    ).toEqual([{ event_type: "projectCreated" }]);
  },
);

zaytraTest(
  {
    sc: "SC-b5n7",
    surface: "Mutation.projectCreate",
    aspect: "error",
    title: "a rejected creator grant rolls back project and role creation",
  },
  async ({ request, endpoints }) => {
    const owner = await session(request, endpoints);
    const { business } = endpoints.databases;
    const input = {
      organizationId: owner.organizationId,
      name: `rollback-${owner.suffix}`,
      displayName: "Rollback",
    };
    const before = await projectState(business, owner.project.name);
    const domains = () =>
      query(
        business,
        "SELECT domain, name FROM iam.role WHERE organization_id=$1 ORDER BY domain, name",
        [before.organization_id],
      );
    const original = await domains();
    // The migration runner uses a dedicated database and a single worker. Reject the
    // final insert after both the project and system role writes have succeeded.
    await query(
      business,
      "ALTER TABLE iam.user_role ADD CONSTRAINT project_test_grant_failure CHECK (domain NOT LIKE 'project:%') NOT VALID",
    );
    try {
      const response = (
        await graphqlResponse(
          request,
          endpoints.gateway,
          ProjectCreateDocument,
          { input },
          owner.headers,
        )
      ).response;
      const body = await response.json();
      expect(body.errors?.length).toBeGreaterThan(0);
      expect(await projectState(business, input.name)).toBeUndefined();
      expect(await domains()).toEqual(original);
    } finally {
      await query(business, "ALTER TABLE iam.user_role DROP CONSTRAINT project_test_grant_failure");
    }
    const retry = await graphql(
      request,
      endpoints.gateway,
      ProjectCreateDocument,
      { input: { ...input, displayName: "Available" } },
      owner.headers,
    );
    expect(retry.projectCreate.userErrors).toEqual([]);
  },
);

zaytraTest(
  {
    sc: ["SC-e8n2", "SC-b8t7", "SC-q5w9"],
    surfaces: ["Mutation.projectCreate", "Query.currentProject"],
    workflow: "iam.projectCreate",
    aspects: ["happy-path", "validation"],
    title: "minimal input creates a readable active project and an invalid identity creates none",
  },
  async ({ request, endpoints }) => {
    const stand = { request, endpoints };
    const { organizationId, headers, suffix } = await session(request, endpoints);
    const { business } = endpoints.databases;
    const parent = decodeGlobalIdByType(organizationId, GlobalIdEntity.Organization);
    const projects = () =>
      query(business, "SELECT id,name FROM iam.project WHERE organization_id=$1 ORDER BY id", [
        parent,
      ]);
    const before = await projects();
    const valid = { organizationId, name: `minimal-${suffix}`, displayName: "Minimal" };
    for (const { field, value } of [
      ...["ab", "Upper-case", "with space", "-edge", "edge-", "two--hyphens", "a".repeat(64)].map(
        (value) => ({ field: "name", value }),
      ),
      ...["   ", "a".repeat(256)].map((value) => ({ field: "displayName", value })),
    ]) {
      const refused = await createProject(stand, { ...valid, [field]: value }, headers);
      expect(refused.project, value).toBeNull();
      expect(refused.userErrors[0], value).toMatchObject({
        code: "INVALID_INPUT",
        field: ["input", field],
      });
    }
    expect(await projects()).toEqual(before);

    const created = await createProject(
      stand,
      { ...valid, displayName: "  Minimal  " },
      { authorization: headers.authorization, "x-organization-id": organizationId },
    );
    expect(created.userErrors).toEqual([]);
    expect(created.project).toMatchObject({ name: valid.name, displayName: "Minimal" });
    const { currentProject } = await graphql(
      request,
      endpoints.gateway,
      ProjectProfileDocument,
      {},
      { ...headers, "x-project-name": valid.name },
    );
    expect(currentProject).toMatchObject({
      id: created.project!.id,
      name: valid.name,
      displayName: "Minimal",
      status: "ACTIVE",
      organization: { id: organizationId },
    });
    await finishedWorkflows(
      endpoints.databases.zaytra_dbos,
      { organizationId },
      "iam.projectCreate",
    );
  },
);

zaytraTest(
  {
    sc: ["SC-m8d3", "SC-q2f7", "SC-g5s3", "SC-z4h6"],
    surface: "Mutation.projectCreate",
    aspects: ["idempotency", "happy-path"],
    title: "normalized input identifies the creation, which is audited without the display name",
  },
  async ({ request, endpoints }) => {
    test.setTimeout(120_000);
    const stand = { request, endpoints };
    const { organizationId, headers, suffix, user } = await session(request, endpoints);
    const { business } = endpoints.databases;
    const input = { organizationId, name: `first-${suffix}`, displayName: `Private ${suffix}` };
    const send = (extra: Partial<ProjectCreateInput> = {}) =>
      inWindow(0, () => createProject(stand, { ...input, ...extra }, headers));
    const first = await send();
    expect(first.userErrors).toEqual([]);
    expect(await send({ status: ProjectStatus.Active })).toEqual(first);
    const second = await send({ name: `second-${suffix}` });
    expect(second.userErrors).toEqual([]);
    expect(second.project!.id).not.toBe(first.project!.id);

    const state = await projectState(business, input.name);
    expect(state).toMatchObject({ roles: ["admin", "manager", "viewer"], grants: ["admin"] });
    expect(encodeGlobalIdByType(state.id, GlobalIdEntity.Project)).toBe(first.project!.id);
    const actor = decodeGlobalIdByType(user.id, GlobalIdEntity.User);
    expect(
      await query(
        business,
        `SELECT actor_type,actor_id,subject_id,payload FROM public.domain_events
         WHERE subject_id=$1 AND event_type='projectCreated'`,
        [state.id],
      ),
    ).toMatchObject([
      {
        actor_type: "user",
        actor_id: actor,
        subject_id: state.id,
        payload: {
          projectId: state.id,
          organizationId: state.organization_id,
          name: input.name,
          displayName: input.displayName,
        },
      },
    ]);
    const records = () => creationRecords(business, state.id);
    await expect.poll(async () => (await records()).length, DELIVERY).toBe(1);
    const [record] = await records();
    expect(record).toEqual({
      actor_id: actor,
      target_type: "Project",
      target_id: state.id,
      changes: [
        expect.objectContaining({ path: "name", after: { state: "VISIBLE", value: input.name } }),
        expect.objectContaining({ path: "displayName", after: { state: "OMITTED" } }),
        expect.objectContaining({ path: "status", after: { state: "VISIBLE", value: "active" } }),
      ],
    });
    expect(JSON.stringify(record)).not.toContain(input.displayName);
  },
);

zaytraTest(
  {
    sc: ["SC-v4k1", "SC-n8h5"],
    surface: "Mutation.projectCreate",
    aspect: "recovery",
    title: "the project is ready while a failing Audit delivery is still being retried",
  },
  async ({ request, endpoints }) => {
    test.setTimeout(120_000);
    const stand = { request, endpoints };
    const { organizationId, headers, suffix } = await session(request, endpoints);
    const { business } = endpoints.databases;
    const input = { organizationId, name: `delivery-${suffix}`, displayName: "Delivery" };
    await setupDelivered(
      endpoints.databases,
      decodeGlobalIdByType(organizationId, GlobalIdEntity.Organization),
    );
    const fault = { action: "audit.auditFactRecorded:batch", projectId: randomUUID() };
    const control = async (operation: "fault" | "stats" | "restore", extra = {}) => {
      const response = await request.post(`${endpoints.proxy}/__test/actions/${operation}`, {
        data: { ...fault, ...extra },
      });
      expect(response.status(), await response.text()).toBe(200);
      return response.json();
    };
    // Three failures keep the consumer behind for seven seconds.
    await control("fault", {
      mode: "RETRYABLE_THROW",
      times: 3,
      match: {
        path: "events.0.payload.audit.operations.0.changes.0.after.value",
        includes: input.name,
      },
    });
    const read = async () =>
      (
        await graphql(
          request,
          endpoints.gateway,
          CurrentProjectDocument,
          {},
          { ...headers, "x-project-name": input.name },
        )
      ).currentProject;
    try {
      const created = await createProject(stand, input, headers);
      expect(created.userErrors).toEqual([]);
      const { id } = await projectState(business, input.name);
      expect(await creationRecords(business, id), "Audit has not consumed the event").toEqual([]);
      await expect
        .poll(async () => (await control("stats")).calls, { timeout: 10_000 })
        .toBeGreaterThan(0);
      expect(await read()).toMatchObject(created.project!);
      await expect
        .poll(async () => (await creationRecords(business, id)).length, { timeout: 30_000 })
        .toBe(1);
      expect((await control("stats")).calls).toBe(4);
      expect(await read()).toMatchObject(created.project!);
    } finally {
      await control("restore");
    }
  },
);

zaytraTest(
  {
    sc: "SC-rb11",
    surfaces: [
      "Mutation.projectCreate",
      "Mutation.projectUpdate",
      "Mutation.projectDelete",
      "Mutation.organizationUpdate",
    ],
    aspects: ["auth-forbidden", "happy-path"],
    title:
      "project administration gives no organization authority and the reverse needs no project",
  },
  async ({ request, endpoints }) => {
    test.setTimeout(60_000);
    const stand = { request, endpoints };
    const { gateway, databases } = endpoints;
    const group = await membership(request, endpoints);
    const { owner, id: organizationId } = group;
    const { domain } = await group.project();
    const projectAdmin = await memberSession(request, endpoints);
    const organizationAdmin = await memberSession(request, endpoints);
    const stranger = await memberSession(request, endpoints);
    await group.invite(projectAdmin.user.email!, domain, "admin");
    const role = await graphql(
      request,
      gateway,
      CreateAccessRoleDocument,
      {
        id: organizationId,
        input: {
          domain: "org",
          name: "project-office",
          displayName: "Project office",
          permissions: [
            { resource: "org.profile", action: Action.Read },
            { resource: "org.projects", action: Action.Admin },
          ],
        },
      },
      owner.headers,
    );
    expect(role.organizationUpdate.userErrors).toEqual([]);
    await group.invite(organizationAdmin.user.email!, "org", "project-office");
    const remove = async (projectId: string, headers: Record<string, string>) =>
      (
        await graphql(
          request,
          gateway,
          ProjectDeleteDocument,
          { projectId, commandKey: randomUUID() },
          headers,
        )
      ).projectDelete;
    const scope = (account: { headers: { authorization: string } }) => ({
      authorization: account.headers.authorization,
      "x-organization-id": organizationId,
    });
    const selected = { "x-project-name": owner.project.name };
    const parent = decodeGlobalIdByType(organizationId, GlobalIdEntity.Organization);
    const state = async () => ({
      projects: await query(
        databases.business,
        `SELECT id,name,display_name,lifecycle_state,updated_at FROM iam.project
         WHERE organization_id=$1 ORDER BY id`,
        [parent],
      ),
      members: await query(
        databases.business,
        "SELECT id,user_id FROM iam.organization_member WHERE organization_id=$1 ORDER BY id",
        [parent],
      ),
      assignments: await query(
        databases.business,
        "SELECT id,user_id,domain,role_id FROM iam.user_role WHERE organization_id=$1 ORDER BY id",
        [parent],
      ),
    });

    const before = await state();
    const inProject = { ...scope(projectAdmin), ...selected };
    const invited = await group.update(
      {
        members: [
          {
            action: A.Invite,
            invite: { email: stranger.user.email!, roles: [{ domain, role: "viewer" }] },
          },
        ],
      },
      inProject,
    );
    expect(invited.userErrors).toMatchObject([{ code: "FORBIDDEN" }]);
    const input = { organizationId, name: `office-${owner.suffix}`, displayName: "Office" };
    const refused = await createProject(stand, input, inProject);
    expect(refused).toMatchObject({ project: null, userErrors: [{ code: "FORBIDDEN" }] });
    const kept = await remove(owner.project.id, inProject);
    expect(kept).toMatchObject({ projectId: null, userErrors: [{ code: "FORBIDDEN" }] });
    expect(await state()).toEqual(before);

    for (const [index, selection] of [{}, selected].entries()) {
      const headers = { ...scope(organizationAdmin), ...selection };
      const created = await createProject(
        stand,
        { ...input, name: `office-${index}-${owner.suffix}` },
        headers,
      );
      expect(created.userErrors).toEqual([]);
      const removed = await remove(created.project!.id, headers);
      expect(removed).toMatchObject({
        projectId: created.project!.id,
        state: "PENDING_DELETION",
        userErrors: [],
      });
    }

    const rename = async (headers: Record<string, string>) =>
      (
        await graphql(
          request,
          gateway,
          ProjectUpdateDocument,
          {
            projectId: owner.project.id,
            operations: { identity: { name: owner.project.name, displayName: "Renamed" } },
          },
          headers,
        )
      ).projectUpdate;
    expect(await rename(scope(projectAdmin))).toMatchObject({
      project: null,
      userErrors: [{ code: "NOT_FOUND" }],
    });
    expect((await rename(inProject)).project?.displayName).toBe("Renamed");
  },
);
