import { randomUUID } from "node:crypto";
import {
  ExternalFileDocument,
  FilePageDocument,
  FileStateScope,
  LibraryFileReadDocument,
  LibraryFilesDocument,
  MediaType,
  MigrationUploadDocument,
  type FilePageQueryVariables,
} from "../../../../../codegen/graphql.js";
import { graphql, graphqlResponse } from "../../../../../fixtures/graphql.js";
import { fileId, mediaLibrary } from "../../../../../fixtures/media.js";
import { session } from "../../../../../fixtures/session.js";
import { expect, zaytraTest } from "../../../../../fixtures/testing.js";

zaytraTest(
  {
    sc: ["SC-y4c9", "SC-k2q8", "SC-m7d3"],
    surfaces: ["Query.files", "Mutation.fileCreate"],
    aspects: ["happy-path", "validation"],
    title: "External source registration, filtered forward and backward pages and cursor scoping",
  },
  async ({ request, endpoints }) => {
    const owner = await session(request, endpoints);
    const other = await session(request, endpoints);
    const page = async (variables: FilePageQueryVariables) =>
      (await graphql(request, endpoints.gateway, FilePageDocument, variables, owner.headers)).files;
    expect(await page({ first: 1 })).toMatchObject({
      totalCount: 0,
      edges: [],
      pageInfo: { startCursor: null, endCursor: null },
    });
    const empty = await graphql(
      request,
      endpoints.gateway,
      MigrationUploadDocument,
      { input: {} },
      owner.headers,
    );
    expect(empty.fileCreate).toMatchObject({
      file: null,
      userErrors: [{ field: ["input"], code: "INVALID_OPERATION" }],
    });
    const register = async (name: string, suffix: string) => {
      const externalId = owner.suffix + suffix;
      // A reference is metadata only. The reserved .invalid hostname cannot serve a download.
      const url = "https://assets.invalid/" + externalId;
      const { fileCreate } = await graphql(
        request,
        endpoints.gateway,
        ExternalFileDocument,
        { externalId, name, url },
        owner.headers,
      );
      expect(fileCreate.userErrors).toEqual([]);
      expect(fileCreate.file).toMatchObject({
        provider: "URL",
        originalName: name,
        originUrl: url,
      });
      return fileCreate.file!.id;
    };
    const a = await register("duplicate", "-1");
    expect(await register("duplicate", "-1")).toBe(a);
    const b = await register("duplicate", "-2");
    await register("irrelevant", "-3");
    const where = { originalName: { _eq: "duplicate" } };
    const first = await page({ first: 1, where });
    expect(first).toMatchObject({
      totalCount: 2,
      pageInfo: { hasNextPage: true, hasPreviousPage: false },
    });
    const after = first.pageInfo.endCursor!;
    const second = await page({ first: 1, after, where });
    expect(second).toMatchObject({
      totalCount: 2,
      pageInfo: { hasNextPage: false, hasPreviousPage: true },
    });
    expect(new Set([first.edges[0].node.id, second.edges[0].node.id])).toEqual(new Set([a, b]));
    const back = await page({ last: 1, before: second.pageInfo.startCursor, where });
    expect(back.edges).toEqual(first.edges);
    expect(await page({ first: 1, after: second.pageInfo.endCursor, where })).toMatchObject({
      totalCount: 2,
      edges: [],
      pageInfo: { startCursor: null, endCursor: null },
    });
    for (const { variables, headers } of [
      { variables: { first: 1, where, after }, headers: other.headers },
      { variables: { first: 1, after }, headers: owner.headers },
      { variables: {}, headers: other.headers },
      { variables: { first: 1, last: 1 }, headers: owner.headers },
    ]) {
      const response = (
        await graphqlResponse(request, endpoints.gateway, FilePageDocument, variables, headers)
      ).response;
      const body = await response.json();
      expect(body.errors?.length).toBeGreaterThan(0);
      expect(body.data?.files).toBeFalsy();
    }
  },
);

const surface = "Query.files";
const idsOf = (nodes: readonly { id: string }[]) => nodes.map(({ id }) => id).sort();

zaytraTest(
  {
    sc: ["SC-v6q2", "SC-x2c9"],
    surfaces: [surface, "Query.file"],
    aspect: "auth-unauthenticated",
    title: "a read without a session or a selected project is unauthenticated",
  },
  async ({ request, endpoints }) => {
    const library = await mediaLibrary(request, endpoints);
    const id = await library.external();
    const { "x-project-name": _, ...withoutProject } = library.owner.headers;
    for (const headers of [{}, withoutProject]) {
      for (const { body } of [
        await graphqlResponse(request, endpoints.gateway, LibraryFilesDocument, {}, headers),
        await graphqlResponse(request, endpoints.gateway, LibraryFileReadDocument, { id }, headers),
      ]) {
        expect(body?.errors).toMatchObject([{ extensions: { code: "UNAUTHENTICATED" } }]);
        expect(Object.values(body?.data ?? {}).filter(Boolean)).toEqual([]);
      }
    }
  },
);

zaytraTest(
  {
    sc: ["SC-f6v9", "SC-u2h5", "SC-z8r3", "SC-c3n8"],
    surface,
    aspect: "tenant-isolation",
    title: "every state of the list stays in the library of the selected project",
  },
  async ({ request, endpoints }) => {
    const library = await mediaLibrary(request, endpoints);
    const outsider = await mediaLibrary(request, endpoints);
    const originalName = "Shared name";
    const active = await library.external({ originalName });
    const trashed = await library.external({ originalName });
    await library.trash(trashed);
    await outsider.external({ originalName });
    await outsider.trash(await outsider.external({ originalName }));

    const where = { originalName: { _eq: originalName } };
    const expected: [FileStateScope | undefined, string[]][] = [
      [undefined, [active]],
      [FileStateScope.Active, [active]],
      [FileStateScope.Deleted, [trashed]],
      [FileStateScope.All, [active, trashed]],
    ];
    for (const [state, ids] of expected) {
      const page = await library.list({ state, where });
      expect(idsOf(page.nodes), state).toEqual(ids.toSorted());
      expect(page.totalCount, state).toBe(ids.length);
    }
    const { nodes } = await library.list({ state: FileStateScope.Deleted });
    expect(nodes).toMatchObject([
      { deletionState: "SOFT_DELETED", deletedAt: expect.any(String), deletionErrorCode: null },
    ]);

    // A project whose library was never opened has no asset group.
    const empty = await mediaLibrary(request, endpoints);
    const owner = [empty.projectId];
    const groups = () => empty.db("SELECT id FROM media.asset_groups WHERE owner_id=$1", owner);
    await empty.db("DELETE FROM media.asset_group_provision WHERE owner_id=$1", owner);
    await empty.db("DELETE FROM media.asset_groups WHERE owner_id=$1", owner);
    expect(await empty.list()).toEqual({
      totalCount: 0,
      nodes: [],
      pageInfo: {
        hasNextPage: false,
        hasPreviousPage: false,
        startCursor: null,
        endCursor: null,
      },
    });
    expect(await groups()).toEqual([]);
  },
);

zaytraTest(
  {
    sc: ["SC-rfm1", "SC-mpv4"],
    surfaces: [surface, "Mutation.fileDelete"],
    aspect: "happy-path",
    title: "usage selects files, a former poster stays and a private document never appears",
  },
  async ({ request, endpoints }) => {
    const library = await mediaLibrary(request, endpoints);
    const poster = await library.external(
      { width: 10, height: 10 },
      { mediaType: MediaType.Image },
    );
    const other = await library.external({ width: 10, height: 10 }, { mediaType: MediaType.Image });
    const video = await library.external({}, { previewFileId: poster });
    const [document] = await library.db(
      `INSERT INTO media.files(id,asset_group_id,provider,origin,access,private_owner,media_type)
       SELECT gen_random_uuid(),asset_group_id,'S3','GENERATED','PRIVATE','app','IMAGE'
       FROM media.files WHERE id=$1 RETURNING id`,
      [fileId(poster)],
    );
    await library.db("INSERT INTO media.file_deletion_states(file_id) VALUES($1)", [document.id]);

    const unused = {
      _and: [
        { usage: { count: { _eq: 0 } } },
        { mediaType: { _eq: "IMAGE" } },
        { width: { _eq: 10 } },
        { processingStatus: { _eq: "READY" } },
      ],
    };
    const before = await library.list({ where: unused });
    expect(idsOf(before.nodes)).toEqual([poster, other].toSorted());
    expect(before.totalCount).toBe(2);
    await library.use(other, "product", randomUUID());
    const after = await library.list({ where: unused });
    expect(idsOf(after.nodes)).toEqual([poster]);
    expect(after.totalCount).toBe(1);

    const removed = await library.remove(video, true);
    expect(removed).toMatchObject({ deletedFileId: video, userErrors: [] });
    expect((await library.read(poster))?.id).toBe(poster);
    for (const where of [undefined, { _not: { usage: { count: { _gt: 100 } } } }]) {
      const page = await library.list({ where, state: FileStateScope.All });
      expect(idsOf(page.nodes)).toEqual([poster, other].toSorted());
      expect(page.totalCount).toBe(2);
    }
  },
);
