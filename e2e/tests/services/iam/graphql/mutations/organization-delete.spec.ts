import { randomUUID } from "node:crypto";
import {
  CurrentProjectDocument,
  OrganizationDeleteDocument,
  ProjectCreateDocument,
  ProjectStatus,
} from "../../../../../codegen/graphql.js";
import { query } from "../../../../../fixtures/database.js";
import { DELIVERY } from "../../../../../fixtures/events.js";
import { graphql } from "../../../../../fixtures/graphql.js";
import { session } from "../../../../../fixtures/session.js";
import { test } from "../../../../../fixtures/api.js";
import { expect, zaytraTest } from "../../../../../fixtures/testing.js";
import { projectState, reachDeadline } from "../../../../../fixtures/project.js";

zaytraTest(
  {
    sc: ["SC-m4y7", "SC-od24", "SC-t5b8", "SC-pj9t", "SC-od22"],
    surface: "Mutation.organizationDelete",
    aspects: ["happy-path", "idempotency"],
    title: "organization deletion closes active and inactive tenants and records each event",
  },
  async ({ request, endpoints }) => {
    test.setTimeout(120_000);
    const owner = await session(request, endpoints);
    const { organizationId, headers } = owner;
    const second = { name: `inactive-${owner.suffix}`, displayName: "Inactive" };
    const create = await graphql(
      request,
      endpoints.gateway,
      ProjectCreateDocument,
      { input: { ...second, organizationId, status: ProjectStatus.Inactive } },
      headers,
    );
    expect(create.projectCreate.userErrors).toEqual([]);
    const current = await graphql(
      request,
      endpoints.gateway,
      CurrentProjectDocument,
      {},
      { ...headers, "x-project-name": second.name },
    );
    expect(current.currentProject).toMatchObject({ ...second, status: "INACTIVE" });
    const { id, organization_id: parent } = await projectState(
      endpoints.databases.business,
      second.name,
    );
    const lookup = async (action: string, params: unknown, callerService: string) => {
      const response = await request.post(`${endpoints.proxy}/__test/actions/call`, {
        data: { action, params, callerService },
      });
      expect(response.status(), await response.text()).toBe(200);
      return (await response.json()).result;
    };
    const byName = () => lookup("iam.getProjectByName", { name: second.name }, "apps");
    const byId = (projectId: string) =>
      lookup("iam.getProjectById", { id: projectId, organizationId: parent }, "notifications");
    const expected = { project: { ...second, id, organizationId: parent } };
    expect(await byName()).toEqual(expected);
    expect(await byId(id)).toEqual(expected);
    const outsider = await session(request, endpoints);
    const foreign = await projectState(endpoints.databases.business, outsider.project.name);
    expect(await byId(foreign.id)).toEqual({ project: null });
    await query(
      endpoints.databases.business,
      "UPDATE iam.auth_user SET email_verified=true WHERE email=$1",
      [owner.user.email],
    );
    const deletion = {
      organizationId,
      handle: `migration-${owner.suffix}`,
      commandKey: randomUUID(),
    };
    const removed = await graphql(
      request,
      endpoints.gateway,
      OrganizationDeleteDocument,
      deletion,
      headers,
    );
    expect(removed.organizationDelete).toMatchObject({
      organizationId,
      state: "PENDING_DELETION",
      requestId: expect.any(String),
      userErrors: [],
    });
    expect(await byName()).toEqual({ project: null });
    expect(await byId(id)).toEqual({ project: null });
    for (const name of [owner.project.name, second.name]) {
      expect(await projectState(endpoints.databases.business, name)).toMatchObject({
        deleted_at: null,
        groups: 1,
        grants: ["admin"],
      });
    }
    expect(
      await query(
        endpoints.databases.business,
        "SELECT FROM public.domain_events WHERE scope_id=$1 AND event_type='projectDeleted'",
        [parent],
      ),
    ).toEqual([]);
    const account = { authorization: headers.authorization };
    const retry = (handle: string) =>
      graphql(
        request,
        endpoints.gateway,
        OrganizationDeleteDocument,
        { ...deletion, handle },
        account,
      );
    const commands = () =>
      query(
        endpoints.databases.business,
        "SELECT command_id FROM iam.lifecycle_command WHERE organization_id=$1 ORDER BY command_id",
        [parent],
      );
    const accepted = await commands();
    expect(accepted).toHaveLength(1);
    expect((await retry(deletion.handle)).organizationDelete).toEqual(removed.organizationDelete);
    expect((await retry("different")).organizationDelete).toMatchObject({
      organizationId: null,
      userErrors: [{ code: "IDEMPOTENCY_CONFLICT" }],
    });
    expect(await commands()).toEqual(accepted);
    await reachDeadline(endpoints.databases.business, "organization", parent);
    expect((await retry(deletion.handle)).organizationDelete).toMatchObject({
      state: "PURGED",
      requestId: null,
      userErrors: [],
    });
    expect((await retry("different")).organizationDelete.userErrors).toMatchObject([
      { code: "IDEMPOTENCY_CONFLICT" },
    ]);
    expect(await commands(), "a replay creates no new work").toEqual(accepted);
    const states = await Promise.all(
      [owner.project.name, second.name].map((name) =>
        projectState(endpoints.databases.business, name),
      ),
    );
    for (const state of states) {
      expect(state).toMatchObject({
        deleted_at: expect.any(Date),
        roles: [],
        grants: [],
        groups: 0,
      });
    }
    const ids = states.map((state) => state.id).sort();
    const events = await query(
      endpoints.databases.business,
      `SELECT subject_id, emit_key, payload FROM public.domain_events
     WHERE scope_id=$1 AND event_type='projectDeleted' ORDER BY dispatch_position`,
      [parent],
    );
    expect(events).toMatchObject(
      ids.map((projectId) => ({
        subject_id: projectId,
        emit_key: `project:${projectId}`,
        payload: { projectId, organizationId: parent },
      })),
    );
    await expect
      .poll(
        () =>
          query(
            endpoints.databases.business,
            `SELECT project_id, aggregate_id, subject_id, command FROM audit.audit_entries
     WHERE organization_id=$1 AND event_type='projectDeleted' ORDER BY project_id`,
            [parent],
          ),
        DELIVERY,
      )
      .toEqual(
        ids.map((projectId) => ({
          project_id: projectId,
          aggregate_id: projectId,
          subject_id: projectId,
          command: "projectDelete",
        })),
      );
  },
);
