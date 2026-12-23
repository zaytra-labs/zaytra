import { randomUUID } from "node:crypto";
import {
  CurrentProjectDocument,
  OrganizationVisibilityDocument,
  ProjectCreateDocument,
  ProjectDeleteDocument,
  ProjectsDocument,
  ProjectUpdateDocument,
} from "../../codegen/graphql.js";
import { query } from "../../fixtures/database.js";
import { graphql } from "../../fixtures/graphql.js";
import { session } from "../../fixtures/session.js";
import { expect, zaytraTest } from "../../fixtures/testing.js";
import { projectState, reachDeadline } from "../../fixtures/project.js";

zaytraTest(
  {
    sc: [
      "SC-u2m6",
      "SC-f3h8",
      "SC-s9c5",
      "SC-j3t7",
      "SC-j4n9",
      "SC-x9n7",
      "SC-d4q9",
      "SC-u6a3",
      "SC-f4a2",
    ],
    surfaces: [
      "Query.currentProject",
      "Mutation.projectUpdate",
      "Mutation.projectDelete",
      "Mutation.projectCreate",
    ],
    aspects: ["happy-path", "idempotency"],
    title: "initial access and media, rename, no-op, deletion and slug reuse",
  },
  async ({ request, endpoints }) => {
    const owner = await session(request, endpoints);
    const { organizationId, project, headers } = owner;
    const { business } = endpoints.databases;
    const before = await projectState(business, project.name);
    expect(before).toMatchObject({
      roles: ["admin", "manager", "viewer"],
      grants: ["admin"],
      groups: 1,
      deleted_at: null,
    });
    const current = await graphql(request, endpoints.gateway, CurrentProjectDocument, {}, headers);
    expect(current.currentProject).toMatchObject({
      ...project,
      status: "ACTIVE",
      organization: { id: organizationId },
      membership: { domain: `project:${before.id}` },
    });
    const noop = await graphql(
      request,
      endpoints.gateway,
      ProjectUpdateDocument,
      {
        projectId: project.id,
        operations: { identity: { name: project.name, displayName: project.displayName } },
      },
      headers,
    );
    expect(noop.projectUpdate.operationResults).toEqual([
      { type: "IDENTITY_UPDATE", applied: false, entityId: project.id, errors: [] },
    ]);
    expect((await projectState(business, project.name)).updated_at).toEqual(before.updated_at);
    const identity = { name: `new-${owner.suffix}`, displayName: "Renamed project" };
    const changed = await graphql(
      request,
      endpoints.gateway,
      ProjectUpdateDocument,
      {
        projectId: project.id,
        operations: { identity: { ...identity, displayName: "  Renamed project  " } },
      },
      headers,
    );
    expect(changed.projectUpdate).toEqual({
      project: { ...identity, id: project.id },
      userErrors: [],
      operationResults: [
        { type: "IDENTITY_UPDATE", applied: true, entityId: project.id, errors: [] },
      ],
    });
    const updatedHeaders = { ...headers, "x-project-name": identity.name };
    const renamed = await graphql(
      request,
      endpoints.gateway,
      CurrentProjectDocument,
      {},
      updatedHeaders,
    );
    expect(renamed.currentProject).toMatchObject({ ...identity, id: project.id });
    const after = await projectState(business, identity.name);
    expect(after).toMatchObject({ id: before.id, display_name: identity.displayName });
    const resolve = async (projectName: string, projectId?: string) =>
      request.post(`${endpoints.iam}/internal/admin-context/resolve`, {
        headers: { authorization: `Bearer ${endpoints.resolverToken}` },
        data: {
          accessToken: owner.token,
          organizationId,
          projectName,
          projectId,
          requestId: randomUUID(),
        },
      });
    expect((await resolve(project.name, project.id)).status()).toBe(403);
    expect((await resolve(identity.name, project.id)).status()).toBe(200);
    const deletion = { projectId: project.id, commandKey: randomUUID() };
    const removed = await graphql(
      request,
      endpoints.gateway,
      ProjectDeleteDocument,
      deletion,
      updatedHeaders,
    );
    expect(removed.projectDelete).toMatchObject({
      projectId: project.id,
      state: "PENDING_DELETION",
      requestId: expect.any(String),
      lifecycleGeneration: 1,
      userErrors: [],
    });
    expect(
      Date.parse(removed.projectDelete.purgeDeadlineAt!) -
        Date.parse(removed.projectDelete.cutoffAt!),
    ).toBe(30 * 86400000);
    expect(await projectState(business, identity.name)).toMatchObject({
      id: before.id,
      roles: before.roles,
      grants: before.grants,
      groups: 1,
      deleted_at: null,
    });
    expect((await resolve(identity.name)).status()).toBe(403);
    const orgHeaders = {
      authorization: headers.authorization,
      "x-organization-id": organizationId,
    };
    const retried = await graphql(
      request,
      endpoints.gateway,
      ProjectDeleteDocument,
      deletion,
      orgHeaders,
    );
    expect(retried.projectDelete).toEqual(removed.projectDelete);
    const retryFromAccount = async () =>
      (
        await graphql(request, endpoints.gateway, ProjectDeleteDocument, deletion, {
          authorization: headers.authorization,
        })
      ).projectDelete;
    expect(await retryFromAccount()).toEqual(removed.projectDelete);
    expect(
      await query(
        business,
        "SELECT event_id FROM public.domain_events WHERE subject_id=$1 AND event_type='projectDeleted'",
        [before.id],
      ),
    ).toHaveLength(0);
    const empty = await graphql(
      request,
      endpoints.gateway,
      ProjectsDocument,
      { organizationId },
      orgHeaders,
    );
    expect(empty.projects).toEqual({ totalCount: 0, edges: [] });
    const { organization } = await graphql(
      request,
      endpoints.gateway,
      OrganizationVisibilityDocument,
      { id: organizationId },
      orgHeaders,
    );
    expect(organization, "the organization stays accessible without a project").toMatchObject({
      id: organizationId,
    });
    await reachDeadline(business, "project", before.id);
    expect(await projectState(business, identity.name)).toMatchObject({
      id: before.id,
      roles: [],
      grants: [],
      groups: 0,
      deleted_at: expect.any(Date),
    });
    const replay = await graphql(
      request,
      endpoints.gateway,
      ProjectDeleteDocument,
      deletion,
      orgHeaders,
    );
    expect(await retryFromAccount()).toEqual(replay.projectDelete);
    expect(replay.projectDelete).toMatchObject({
      projectId: project.id,
      state: "PURGED",
      requestId: null,
      userErrors: [],
    });
    expect(
      await query(
        business,
        "SELECT event_id FROM public.domain_events WHERE subject_id=$1 AND event_type='projectDeleted'",
        [before.id],
      ),
    ).toHaveLength(1);
    const recreated = await graphql(
      request,
      endpoints.gateway,
      ProjectCreateDocument,
      { input: { organizationId, ...identity } },
      orgHeaders,
    );
    expect(recreated.projectCreate.userErrors).toEqual([]);
    const replacement = recreated.projectCreate.project!;
    expect(replacement.id).not.toEqual(project.id);
    // A stale tab cannot silently select the new owner of a reused route.
    expect((await resolve(identity.name, project.id)).status()).toBe(403);
    expect((await resolve(identity.name, replacement.id)).status()).toBe(200);
    const refreshed = await graphql(
      request,
      endpoints.gateway,
      CurrentProjectDocument,
      {},
      { ...updatedHeaders, "x-project-id": replacement.id },
    );
    expect(refreshed.currentProject).toMatchObject(replacement);
  },
);
