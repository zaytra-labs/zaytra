import { randomUUID } from "node:crypto";
import { decodeGlobalIdByType, GlobalIdEntity } from "@zaytra/graphql-global-id";
import {
  CurrentProjectDocument,
  ProjectCreateDocument,
  ProjectDeleteDocument,
} from "../../../../../codegen/graphql.js";
import { query } from "../../../../../fixtures/database.js";
import { setupDelivered } from "../../../../../fixtures/events.js";
import { graphql, graphqlResponse } from "../../../../../fixtures/graphql.js";
import { memberSession, membership } from "../../../../../fixtures/membership.js";
import { session } from "../../../../../fixtures/session.js";
import { test } from "../../../../../fixtures/api.js";
import { expect, zaytraTest } from "../../../../../fixtures/testing.js";
import { projectState, reachDeadline } from "../../../../../fixtures/project.js";

zaytraTest(
  {
    sc: ["SC-a9m3", "SC-e5u8", "SC-r9u4", "SC-d1x8", "SC-k4y7"],
    surfaces: ["Mutation.projectDelete", "Mutation.projectCreate", "Query.currentProject"],
    aspects: ["idempotency", "tenant-isolation"],
    title: "purge cleans only the project's own Media and a reused slug inherits nothing",
  },
  async ({ request, endpoints }) => {
    const owner = await session(request, endpoints);
    const { business } = endpoints.databases;
    const project = await projectState(business, owner.project.name);
    const [group] = await query(
      business,
      `SELECT g.id, m.user_id FROM media.asset_groups g
     JOIN iam.organization_member m ON m.organization_id=$1 AND m.is_owner
     WHERE g.owner_type='project' AND g.owner_id=$2`,
      [project.organization_id, project.id],
    );
    const params = {
      projectId: project.id,
      organizationId: project.organization_id,
      userId: group.user_id,
    };
    const call = (action: string, callerService: string) =>
      request.post(`${endpoints.proxy}/__test/actions/call`, {
        data: { action, callerService, params },
      });
    const retry = await call("media.provisionProjectAssetGroup", "iam");
    expect((await retry.json()).result).toMatchObject({
      assetGroup: { id: group.id, ownerType: "project", ownerId: project.id },
      userErrors: [],
    });
    for (const action of ["media.provisionProjectAssetGroup", "media.removeProjectAssetGroup"]) {
      const denied = await call(action, "apps");
      expect((await denied.json()).error.message).toContain(
        "MEDIA_PROJECT_ASSET_GROUP_CALLER_FORBIDDEN",
      );
    }

    // An organization file survives project closure. Only entityDeleted can unlink it.
    const fileId = randomUUID();
    await query(
      business,
      `INSERT INTO media.files(id, asset_group_id, provider, origin, url)
     SELECT $1, id, 'URL', 'EXTERNAL', 'https://example.invalid/logo.png' FROM media.asset_groups
     WHERE owner_type='organization' AND owner_id=$2`,
      [fileId, project.organization_id],
    );
    await query(business, "INSERT INTO media.file_deletion_states(file_id) VALUES ($1)", [fileId]);
    await query(
      business,
      `INSERT INTO media.file_back_refs(file_id, service, entity_type, entity_id, role)
     VALUES ($1,'project','project',$2,'logo'), ($1,'iam','organization',$3,'logo')`,
      [fileId, project.id, project.organization_id],
    );
    const createProject = async (identity: { name: string; displayName: string }) => {
      const { projectCreate } = await graphql(
        request,
        endpoints.gateway,
        ProjectCreateDocument,
        { input: { organizationId: owner.organizationId, ...identity } },
        { authorization: owner.headers.authorization, "x-organization-id": owner.organizationId },
      );
      expect(projectCreate.userErrors).toEqual([]);
      return projectCreate.project!;
    };
    /** Files of the project's own group and references of the project to any file. */
    const media = async (projectId: string) => ({
      files: await query(
        business,
        `SELECT f.id,f.url,f.deleted_at FROM media.files f
         JOIN media.asset_groups g ON g.id=f.asset_group_id
         WHERE g.owner_type='project' AND g.owner_id=$1 ORDER BY f.id`,
        [projectId],
      ),
      references: await query(
        business,
        `SELECT file_id,service,role FROM media.file_back_refs
         WHERE entity_type='project' AND entity_id=$1 ORDER BY file_id`,
        [projectId],
      ),
    });
    const sibling = { name: `sibling-${owner.suffix}`, displayName: "Sibling" };
    await createProject(sibling);
    const { id: siblingId } = await projectState(business, sibling.name);
    const siblingFile = randomUUID();
    await query(
      business,
      `INSERT INTO media.files(id, asset_group_id, provider, origin, url)
       SELECT $1, id, 'URL', 'EXTERNAL', 'https://example.invalid/sibling.png'
       FROM media.asset_groups WHERE owner_type='project' AND owner_id=$2`,
      [siblingFile, siblingId],
    );
    await query(business, "INSERT INTO media.file_deletion_states(file_id) VALUES ($1)", [
      siblingFile,
    ]);
    await query(
      business,
      `INSERT INTO media.file_back_refs(file_id, service, entity_type, entity_id, role)
       VALUES ($1,'project','project',$2,'logo')`,
      [siblingFile, siblingId],
    );
    const siblingMedia = await media(siblingId);
    expect(siblingMedia).toMatchObject({
      files: [{ id: siblingFile, deleted_at: null }],
      references: [{ file_id: siblingFile }],
    });
    const deleted = await graphql(
      request,
      endpoints.gateway,
      ProjectDeleteDocument,
      { projectId: owner.project.id, commandKey: randomUUID() },
      owner.headers,
    );
    expect(deleted.projectDelete.userErrors).toEqual([]);
    expect((await projectState(business, owner.project.name)).groups).toBe(1);
    expect(
      await query(business, "SELECT FROM media.file_back_refs WHERE file_id=$1", [fileId]),
    ).toHaveLength(2);
    await reachDeadline(business, "project", project.id);
    expect((await projectState(business, owner.project.name)).groups).toBe(0);
    expect(
      await query(
        business,
        "SELECT service, entity_id FROM media.file_back_refs WHERE file_id=$1",
        [fileId],
      ),
    ).toEqual([{ service: "iam", entity_id: project.organization_id }]);
    expect(await media(siblingId)).toEqual(siblingMedia);

    const { name } = owner.project;
    const replacement = await createProject({ name, displayName: "Replacement" });
    expect(replacement.id).not.toBe(owner.project.id);
    const current = await projectState(business, name);
    expect(current).toMatchObject({
      deleted_at: null,
      groups: 1,
      roles: ["admin", "manager", "viewer"],
      grants: ["admin"],
    });
    expect(current.id).not.toBe(project.id);
    expect(await media(current.id)).toEqual({ files: [], references: [] });
    // Repeat both cleanup calls of the closed project while its slug has a new owner.
    const cleanup = async (action: string, cleanupParams: object) => {
      const response = await request.post(`${endpoints.proxy}/__test/actions/call`, {
        data: { action, callerService: "iam", params: cleanupParams },
      });
      expect(response.status(), await response.text()).toBe(200);
      return (await response.json()).result;
    };
    expect(
      await cleanup("media.deleteAssetGroup", { ownerType: "project", ownerId: project.id }),
    ).toMatchObject({ userErrors: [] });
    expect(
      await cleanup("media.entityDeleted", {
        entityRef: { service: "project", entityType: "project", entityId: project.id },
      }),
    ).toMatchObject({ unlinkedCount: 0 });
    expect(await projectState(business, name)).toEqual(current);
    expect(await media(siblingId)).toEqual(siblingMedia);

    const load = (projectId: string) =>
      graphqlResponse(
        request,
        endpoints.gateway,
        CurrentProjectDocument,
        {},
        { ...owner.headers, "x-project-id": projectId },
      );
    const stale = await load(owner.project.id);
    expect(stale.status).toBe(403);
    expect(stale.body?.data ?? null).toBeNull();
    expect((await load(replacement.id)).body?.data?.currentProject).toMatchObject(replacement);
  },
);

/** The complete state that a refused deletion must leave behind. */
const deletionState = (business: string, projectId: string) =>
  query(
    business,
    `SELECT p.name,p.display_name,p.lifecycle_state,p.request_id,p.updated_at,
       ARRAY(SELECT u.id FROM iam.user_role u WHERE u.domain='project:'||p.id ORDER BY 1) AS access,
       ARRAY(SELECT g.id FROM media.asset_groups g
         WHERE g.owner_type='project' AND g.owner_id=p.id::text ORDER BY 1) AS groups,
       (SELECT count(*)::int FROM iam.lifecycle_command c WHERE c.project_id=p.id) AS commands,
       (SELECT count(*)::int FROM public.domain_events e WHERE e.subject_id=p.id::text
         AND e.event_type<>'auditFactRecorded') AS events
     FROM iam.project p WHERE p.id=$1`,
    [projectId],
  );

zaytraTest(
  {
    sc: ["SC-k2f9", "SC-r6c1", "SC-h4m8", "SC-t6z2"],
    surface: "Mutation.projectDelete",
    aspects: ["validation", "auth-forbidden", "auth-unauthenticated"],
    title: "deletion without a valid ID, organization scope or permission starts nothing",
  },
  async ({ request, endpoints }) => {
    test.setTimeout(60_000);
    const { business, zaytra_dbos } = endpoints.databases;
    const group = await membership(request, endpoints);
    const { owner, id: organizationId } = group;
    const { domain } = await group.project();
    const member = await memberSession(request, endpoints);
    const projectAdmin = await memberSession(request, endpoints);
    await group.invite(member.user.email!, "org", "member");
    await group.invite(projectAdmin.user.email!, domain, "admin");
    const { id } = await projectState(business, owner.project.name);
    const remove = async (projectId: string, headers: Record<string, string>) =>
      (
        await graphql(
          request,
          endpoints.gateway,
          ProjectDeleteDocument,
          { projectId, commandKey: randomUUID() },
          headers,
        )
      ).projectDelete;
    const workflows = () =>
      query(
        zaytra_dbos,
        `SELECT count(*)::int AS n FROM dbos.workflow_status
         WHERE attributes->>'zaytraOperation'='iam.projectDelete'`,
      );
    const before = await deletionState(business, id);
    expect(before).toMatchObject([{ lifecycle_state: "ACTIVE", commands: 0 }]);
    const started = await workflows();
    for (const invalid of ["broken", organizationId]) {
      expect(await remove(invalid, owner.headers)).toMatchObject({
        projectId: null,
        userErrors: [{ code: "INVALID_ID", field: ["projectId"] }],
      });
    }
    expect(
      await remove(owner.project.id, { authorization: owner.headers.authorization }),
    ).toMatchObject({ projectId: null, state: null, userErrors: [{ code: "FORBIDDEN" }] });
    expect(await remove(owner.project.id, {})).toMatchObject({
      projectId: null,
      userErrors: [{ code: "UNAUTHENTICATED" }],
    });
    expect(await workflows()).toEqual(started);

    for (const { headers } of [member, projectAdmin]) {
      expect(
        await remove(owner.project.id, {
          ...owner.headers,
          authorization: headers.authorization,
        }),
      ).toMatchObject({ projectId: null, state: null, userErrors: [{ code: "FORBIDDEN" }] });
    }
    expect(await deletionState(business, id)).toEqual(before);
    const { currentProject } = await graphql(
      request,
      endpoints.gateway,
      CurrentProjectDocument,
      {},
      owner.headers,
    );
    expect(currentProject).toMatchObject(owner.project);
  },
);

zaytraTest(
  {
    sc: ["SC-a7d2"],
    surface: "Mutation.projectDelete",
    aspect: "error",
    title: "a database failure keeps the project and answers without internal details",
  },
  async ({ request, endpoints }) => {
    const owner = await session(request, endpoints);
    const { business, zaytra_dbos } = endpoints.databases;
    const { id } = await projectState(business, owner.project.name);
    const constraint = "project_test_deletion_failure";
    const failures = () =>
      query(
        zaytra_dbos,
        `SELECT workflow_uuid FROM dbos.workflow_status
         WHERE attributes->>'zaytraOperation'='iam.projectDelete' AND status='ERROR'`,
      );
    const remove = () =>
      graphqlResponse(
        request,
        endpoints.gateway,
        ProjectDeleteDocument,
        { projectId: owner.project.id, commandKey: randomUUID() },
        owner.headers,
      );
    const before = await deletionState(business, id);
    const failedBefore = await failures();
    await query(
      business,
      `ALTER TABLE iam.project ADD CONSTRAINT ${constraint}
       CHECK (lifecycle_state <> 'PENDING_DELETION') NOT VALID`,
    );
    try {
      const { status, body, response } = await remove();
      expect(status).toBe(200);
      expect(body?.data?.projectDelete ?? null).toBeNull();
      expect(body?.errors).toMatchObject([
        {
          message: "Internal server error",
          path: ["projectDelete"],
          extensions: { code: "INTERNAL_SERVER_ERROR" },
        },
      ]);
      const text = await response.text();
      for (const internal of [constraint, "iam.project", "UPDATE", "stack", owner.project.name]) {
        expect(text).not.toContain(internal);
      }
      expect(await deletionState(business, id)).toEqual(before);
      expect(await failures()).toHaveLength(failedBefore.length + 1);
    } finally {
      await query(business, `ALTER TABLE iam.project DROP CONSTRAINT ${constraint}`);
    }
    const { currentProject } = await graphql(
      request,
      endpoints.gateway,
      CurrentProjectDocument,
      {},
      owner.headers,
    );
    expect(currentProject).toMatchObject(owner.project);
    expect((await remove()).body?.data?.projectDelete).toMatchObject({
      projectId: owner.project.id,
      state: "PENDING_DELETION",
    });
  },
);

zaytraTest(
  {
    sc: "SC-e7r2",
    surface: "Mutation.projectDelete",
    aspect: "recovery",
    title: "purge completes while the Audit delivery of the deletion is still being retried",
  },
  async ({ request, endpoints }) => {
    test.setTimeout(180_000);
    const owner = await session(request, endpoints);
    const { business } = endpoints.databases;
    const { id } = await projectState(business, owner.project.name);
    const fault = { action: "audit.auditFactRecorded:batch", projectId: randomUUID() };
    const control = async (operation: "fault" | "stats" | "restore", extra = {}) => {
      const response = await request.post(`${endpoints.proxy}/__test/actions/${operation}`, {
        data: { ...fault, ...extra },
      });
      expect(response.status(), await response.text()).toBe(200);
      return response.json();
    };
    const records = () =>
      query(
        business,
        "SELECT event_id FROM audit.audit_entries WHERE aggregate_id=$1 AND event_type='projectDeleted'",
        [id],
      );
    await setupDelivered(
      endpoints.databases,
      decodeGlobalIdByType(owner.organizationId, GlobalIdEntity.Organization),
    );
    const deleted = await graphql(
      request,
      endpoints.gateway,
      ProjectDeleteDocument,
      { projectId: owner.project.id, commandKey: randomUUID() },
      owner.headers,
    );
    expect(deleted.projectDelete.userErrors).toEqual([]);
    // Five failures keep the consumer behind for 31 seconds.
    await control("fault", {
      mode: "RETRYABLE_THROW",
      times: 5,
      match: { path: "events.0.payload.eventType", includes: "projectDeleted" },
    });
    try {
      await reachDeadline(business, "project", id);
      expect(await records(), "Audit has not consumed the deletion").toEqual([]);
      const purged = await projectState(business, owner.project.name);
      expect(purged).toMatchObject({ deleted_at: expect.any(Date), roles: [], groups: 0 });
      await expect
        .poll(async () => (await control("stats")).calls, { timeout: 10_000 })
        .toBeGreaterThan(0);
      await expect
        .poll(async () => (await records()).length, { timeout: 60_000, intervals: [1000] })
        .toBe(1);
      expect((await control("stats")).calls).toBe(6);
      expect(await projectState(business, owner.project.name)).toEqual(purged);
      expect(
        await query(
          business,
          "SELECT event_id FROM public.domain_events WHERE subject_id=$1 AND event_type='projectDeleted'",
          [id],
        ),
      ).toHaveLength(1);
    } finally {
      await control("restore");
    }
  },
);
