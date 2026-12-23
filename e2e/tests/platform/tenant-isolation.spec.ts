import { randomUUID } from "node:crypto";
import { decodeGlobalIdByType, GlobalIdEntity } from "@zaytra/graphql-global-id";
import {
  ExternalFileDocument,
  FilePageDocument,
  LookupOrganizationDocument,
  MigrationDeleteAttachedDocument,
  MigrationFileDocument,
  OrganizationMemberOperationAction as Action,
  ProjectCreateDocument,
  ProjectUpdateDocument,
} from "../../codegen/graphql.js";
import { query } from "../../fixtures/database.js";
import { graphql, graphqlResponse } from "../../fixtures/graphql.js";
import { memberSession, membership } from "../../fixtures/membership.js";
import { session } from "../../fixtures/session.js";
import { expect, zaytraTest } from "../../fixtures/testing.js";

/** Rows of the resources and the events that a successful change would publish. */
async function canonicalState(database: string, fileId: string, projectId: string) {
  const file = decodeGlobalIdByType(fileId, GlobalIdEntity.File);
  const project = decodeGlobalIdByType(projectId, GlobalIdEntity.Project);
  return {
    files: await query(database, "SELECT to_jsonb(f) AS row FROM media.files f WHERE id=$1", [
      file,
    ]),
    projects: await query(database, "SELECT to_jsonb(p) AS row FROM iam.project p WHERE id=$1", [
      project,
    ]),
    events: await query(
      database,
      `SELECT event_type FROM public.domain_events
       WHERE subject_id=ANY($1) AND event_type IN ('fileDeleted','projectUpdated')`,
      [[file, project]],
    ),
  };
}

/** The gateway refuses a scope the caller cannot select before any service runs. */
function expectScopeRefused(
  { status, body }: { status: number; body?: { data?: unknown; errors?: readonly unknown[] } },
  operation: string,
) {
  expect(status, operation).toBe(403);
  expect(body?.data, operation).toBeNull();
  expect(body?.errors, operation).toHaveLength(1);
  expect(body?.errors, operation).toMatchObject([
    { extensions: { code: "ADMIN_CONTEXT_SCOPE_INVALID" } },
  ]);
}

zaytraTest(
  {
    sc: "SC-p6r3",
    surfaces: [
      "Query.file",
      "Query.files",
      "Query.organization",
      "Mutation.fileDelete",
      "Mutation.projectUpdate",
    ],
    aspect: "tenant-isolation",
    title: "a foreign organization and a neighbouring project neither see nor change a resource",
  },
  async ({ request, endpoints }) => {
    const owner = await session(request, endpoints);
    const outsider = await session(request, endpoints);
    const marker = `private-${randomUUID()}`;
    const { fileCreate } = await graphql(
      request,
      endpoints.gateway,
      ExternalFileDocument,
      { externalId: marker, name: marker, url: `https://assets.invalid/${marker}` },
      owner.headers,
    );
    expect(fileCreate.userErrors).toEqual([]);
    const fileId = fileCreate.file!.id;

    const { projectCreate } = await graphql(
      request,
      endpoints.gateway,
      ProjectCreateDocument,
      {
        input: {
          organizationId: owner.organizationId,
          name: `neighbour-${randomUUID()}`,
          displayName: "Neighbour",
        },
      },
      owner.headers,
    );
    expect(projectCreate.userErrors).toEqual([]);

    const own = await graphql(
      request,
      endpoints.gateway,
      MigrationFileDocument,
      { id: fileId },
      owner.headers,
    );
    expect(own.file?.id).toBe(fileId);
    const before = await canonicalState(endpoints.databases.business, fileId, owner.project.id);
    expect(before.files).toHaveLength(1);

    const call = (headers: Record<string, string>) => ({
      file: () =>
        graphqlResponse(request, endpoints.gateway, MigrationFileDocument, { id: fileId }, headers),
      files: () =>
        graphqlResponse(request, endpoints.gateway, FilePageDocument, { first: 10 }, headers),
      fileDelete: () =>
        graphqlResponse(
          request,
          endpoints.gateway,
          MigrationDeleteAttachedDocument,
          { id: fileId },
          headers,
        ),
      organization: () =>
        graphqlResponse(
          request,
          endpoints.gateway,
          LookupOrganizationDocument,
          { id: owner.organizationId, name: `migration-${owner.suffix}` },
          headers,
        ),
      projectUpdate: () =>
        graphqlResponse(
          request,
          endpoints.gateway,
          ProjectUpdateDocument,
          {
            projectId: owner.project.id,
            operations: { identity: { name: owner.project.name, displayName: "Taken over" } },
          },
          headers,
        ),
    });

    // A valid scope of the caller answers as if the resource did not exist.
    const strangers = {
      "a foreign tenant in its own scope": outsider.headers,
      "the owner in a neighbouring project": {
        ...owner.headers,
        "x-project-name": projectCreate.project!.name,
      },
    };
    const foreignScope = call({
      ...owner.headers,
      authorization: outsider.headers.authorization,
    });
    // The second pass runs after the first one has filled every cache.
    for (const pass of ["cold", "warm"]) {
      for (const [caller, headers] of Object.entries(strangers)) {
        const { file, files, fileDelete } = call(headers);
        const read = await file();
        expect(read, `file: ${caller}, ${pass}`).toMatchObject({ status: 200 });
        expect(read.body, `file: ${caller}, ${pass}`).toEqual({ data: { file: null } });
        const page = await files();
        expect(page.status, `files: ${caller}, ${pass}`).toBe(200);
        expect(page.body?.errors, `files: ${caller}, ${pass}`).toBeUndefined();
        expect(page.body?.data?.files, `files: ${caller}, ${pass}`).toMatchObject({
          totalCount: 0,
          edges: [],
        });
        const removal = await fileDelete();
        expect(removal.status, `fileDelete: ${caller}, ${pass}`).toBe(200);
        expect(removal.body?.errors, `fileDelete: ${caller}, ${pass}`).toBeUndefined();
        expect(removal.body?.data?.fileDelete, `fileDelete: ${caller}, ${pass}`).toMatchObject({
          deletedFileId: null,
          userErrors: [{ code: "FILE_NOT_FOUND" }],
        });
      }
      for (const [operation, send] of Object.entries(foreignScope)) {
        expectScopeRefused(await send(), `${operation}: the owner's scope, ${pass}`);
      }
    }

    const outside = call(outsider.headers);
    const organization = await outside.organization();
    expect(organization.status).toBe(200);
    expect(organization.body).toEqual({ data: { selected: null, named: null } });
    const update = await outside.projectUpdate();
    expect(update.status).toBe(200);
    expect(update.body?.errors).toBeUndefined();
    expect(update.body?.data?.projectUpdate).toMatchObject({
      project: null,
      userErrors: [{ code: "NOT_FOUND" }],
    });
    expect(await canonicalState(endpoints.databases.business, fileId, owner.project.id)).toEqual(
      before,
    );
  },
);

zaytraTest(
  {
    sc: "SC-p6r3",
    surfaces: ["Query.file", "Query.files", "Mutation.fileCreate", "Mutation.fileDelete"],
    aspects: ["tenant-isolation", "auth-forbidden"],
    title: "a removed member loses cached reads and cannot repeat an accepted command",
  },
  async ({ request, endpoints }) => {
    const { owner, project, invite, apply } = await membership(request, endpoints);
    const member = await memberSession(request, endpoints);
    await invite(member.user.email, (await project()).domain, "admin");
    const headers = { ...owner.headers, authorization: member.headers.authorization };
    const marker = `member-${randomUUID()}`;
    const input = { externalId: marker, name: marker, url: `https://assets.invalid/${marker}` };
    const create = () =>
      graphqlResponse(request, endpoints.gateway, ExternalFileDocument, input, headers);

    const accepted = await create();
    expect(accepted.body?.errors).toBeUndefined();
    const fileId = accepted.body!.data!.fileCreate.file!.id;
    expect((await create()).body?.data?.fileCreate.file?.id).toBe(fileId);
    const readFile = () =>
      graphqlResponse(request, endpoints.gateway, MigrationFileDocument, { id: fileId }, headers);
    const readPage = () =>
      graphqlResponse(request, endpoints.gateway, FilePageDocument, { first: 10 }, headers);
    for (let warm = 0; warm < 2; warm++) {
      expect((await readFile()).body?.data?.file?.id).toBe(fileId);
      expect((await readPage()).body?.data?.files.totalCount).toBe(1);
    }
    const before = await canonicalState(endpoints.databases.business, fileId, owner.project.id);

    await apply({
      members: [{ action: Action.Remove, remove: { userId: member.user.id } }],
    });

    // The same token, cache entries and command identity as before the removal.
    const refused = {
      "Query.file": readFile,
      "Query.files": readPage,
      "Mutation.fileCreate": create,
      "Mutation.fileDelete": () =>
        graphqlResponse(
          request,
          endpoints.gateway,
          MigrationDeleteAttachedDocument,
          { id: fileId },
          headers,
        ),
    };
    for (const [operation, send] of Object.entries(refused)) {
      expectScopeRefused(await send(), operation);
    }
    expect(await canonicalState(endpoints.databases.business, fileId, owner.project.id)).toEqual(
      before,
    );
    const visible = await graphql(
      request,
      endpoints.gateway,
      MigrationFileDocument,
      { id: fileId },
      owner.headers,
    );
    expect(visible.file?.id).toBe(fileId);
  },
);
