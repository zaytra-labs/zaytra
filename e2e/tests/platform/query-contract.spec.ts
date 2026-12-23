import { encodeGlobalIdByType, GlobalIdEntity } from "@zaytra/graphql-global-id";
import {
  ActorNameDocument,
  FilePageDocument,
  HistoryDocument,
  LibraryFileReadDocument,
  LibraryFilesDocument,
  type FilePageQueryVariables,
  type FileWhereInput,
} from "../../codegen/graphql.js";
import { withoutReading } from "../../fixtures/audit.js";
import { query } from "../../fixtures/database.js";
import { graphql, graphqlResponse } from "../../fixtures/graphql.js";
import { fileId, mediaLibrary } from "../../fixtures/media.js";
import { expect, zaytraTest } from "../../fixtures/testing.js";

const named = (originalName: string): FileWhereInput => ({ originalName: { _eq: originalName } });

zaytraTest(
  {
    sc: ["SC-7685", "SC-gq31"],
    surface: "Query.files",
    aspects: ["happy-path", "validation"],
    title: "tied sort keys are traversed once in both directions and a wrong page is an error",
  },
  async ({ request, endpoints }) => {
    const { gateway } = endpoints;
    const library = await mediaLibrary(request, endpoints);
    const neighbour = await mediaLibrary(request, endpoints);
    const { headers } = library.owner;
    const page = async (variables: FilePageQueryVariables) =>
      (await graphql(request, gateway, FilePageDocument, variables, headers)).files;
    const ids = ({ edges }: Awaited<ReturnType<typeof page>>) => edges.map(({ node }) => node.id);
    const tied: string[] = [];
    for (let position = 0; position < 5; position++) {
      tied.push(await library.external({ originalName: "tied" }));
    }
    await library.external({ originalName: "another" });
    const where = named("tied");

    const first = await page({ first: 2, where });
    expect(await page({ first: 2, where })).toEqual(first);
    const second = await page({ first: 2, after: first.pageInfo.endCursor, where });
    const third = await page({ first: 2, after: second.pageInfo.endCursor, where });
    expect([first, second, third].map(({ pageInfo }) => pageInfo.hasNextPage)).toEqual([
      true,
      true,
      false,
    ]);
    const forward = [first, second, third].flatMap(ids);
    expect([...forward].sort()).toEqual([...tied].sort());
    const beforeLast = await page({ last: 2, before: third.pageInfo.startCursor, where });
    const beforeThat = await page({ last: 2, before: beforeLast.pageInfo.startCursor, where });
    expect([beforeThat, beforeLast, third].flatMap(ids)).toEqual(forward);
    expect(await page({ first: 2, after: third.pageInfo.endCursor, where })).toMatchObject({
      totalCount: 5,
      edges: [],
      pageInfo: { startCursor: null, endCursor: null, hasNextPage: false },
    });

    const after = first.pageInfo.endCursor;
    const wrong: {
      variables: FilePageQueryVariables;
      headers?: typeof headers;
      code?: string;
    }[] = [
      { variables: { first: 2, after: "corrupted", where } },
      { variables: { first: 2, after, where: named("another") } },
      { variables: { first: 2, after, where }, headers: neighbour.owner.headers },
      { variables: { first: 101, where }, code: "PAGE_SIZE_TOO_LARGE" },
      { variables: { where } },
    ];
    for (const { variables, headers: sender = headers, code = "BAD_USER_INPUT" } of wrong) {
      const { body } = await graphqlResponse(request, gateway, FilePageDocument, variables, sender);
      expect(body?.data?.files, JSON.stringify(variables)).toBeFalsy();
      expect(body?.errors?.[0]?.extensions?.code).toBe(code);
    }
    const duplicated = await graphqlResponse(
      request,
      gateway,
      `{
        files(first: 2, orderBy: [
          { field: originalName, direction: asc }, { field: originalName, direction: desc }
        ]) { totalCount }
      }`,
      {},
      headers,
    );
    expect(duplicated.body?.data).toBeFalsy();
    expect(duplicated.body?.errors?.[0]).toMatchObject({
      message: "Duplicate orderBy field",
      extensions: { code: "BAD_USER_INPUT" },
    });
  },
);

zaytraTest(
  {
    sc: "SC-4qxl",
    surface: "Query.files",
    aspect: "validation",
    title: "no filter returns or counts a deleted file",
  },
  async ({ request, endpoints }) => {
    const library = await mediaLibrary(request, endpoints);
    const kept = await library.external({ originalName: "kept" });
    const deleted = await library.external({ originalName: "deleted" });
    await library.trash(deleted);

    const filters: FileWhereInput[] = [
      { _or: [named("deleted"), named("kept")] },
      { _or: [{ id: { _eq: deleted } }, { originalName: { _in: ["deleted", "kept"] } }] },
      { _not: { _and: [named("kept"), named("deleted")] } },
    ];
    for (const where of filters) {
      const { totalCount, nodes } = await library.list({ where });
      expect(
        nodes.map(({ id }) => id),
        JSON.stringify(where),
      ).toEqual([kept]);
      expect(totalCount).toBe(1);
    }
    // The deletion time is not a part of the public filter at all.
    const { body } = await graphqlResponse(
      request,
      endpoints.gateway,
      `{
        files(first: 10, where: {
          _or: [{ deletedAt: { _isNot: null } }, { originalName: { _eq: "deleted" } }]
        }) { totalCount edges { node { id } } }
      }`,
      {},
      library.owner.headers,
    );
    expect(body?.data).toBeFalsy();
    expect(body?.errors?.length).toBeGreaterThan(0);
  },
);

zaytraTest(
  {
    sc: ["SC-nx6t", "SC-m9td"],
    surface: "Query.files",
    aspect: "happy-path",
    title:
      "prefix and suffix comparisons ignore case, and their negations keep files without a name",
  },
  async ({ request, endpoints }) => {
    const library = await mediaLibrary(request, endpoints);
    const names = ["Report", "report quarterly", "Annual report"];
    for (const originalName of names) {
      await library.external({ originalName });
    }
    await library.external();
    const found = async (where: FileWhereInput) =>
      (await library.list({ where })).nodes.map((node) => node.originalName ?? null).sort();
    const [exact, starting, ending] = names;
    // The Admin filter bar sends these conditions for its operators.
    const cases: [FileWhereInput, (string | null | undefined)[]][] = [
      [{ originalName: { _startsWithi: "Rep" } }, [exact, starting]],
      [{ _not: { originalName: { _startsWithi: "Rep" } } }, [ending, null]],
      [{ originalName: { _eq: "Report" } }, [exact]],
      [{ originalName: { _endsWithi: "report" } }, [exact, ending]],
      [{ _not: { originalName: { _endsWithi: "report" } } }, [starting, null]],
    ];
    for (const [where, expected] of cases) {
      expect(await found(where), JSON.stringify(where)).toEqual([...expected].sort());
    }
  },
);

zaytraTest(
  {
    sc: "SC-e153",
    surface: "Query.file",
    aspect: "validation",
    title: "an ID of another type is rejected even when its key belongs to a file",
  },
  async ({ request, endpoints }) => {
    const library = await mediaLibrary(request, endpoints);
    const id = await library.external();
    const { project, headers } = library.owner;
    for (const other of [project.id, encodeGlobalIdByType(fileId(id), GlobalIdEntity.Project)]) {
      const { body } = await withoutReading(endpoints.databases.business, ["media.files"], () =>
        graphqlResponse(
          request,
          endpoints.gateway,
          LibraryFileReadDocument,
          { id: other },
          headers,
        ),
      );
      expect(body?.data?.file).toBeFalsy();
      expect(body?.errors?.[0]).toMatchObject({
        message: "Invalid File ID",
        extensions: { code: "BAD_USER_INPUT" },
      });
    }
    expect((await library.read(id))?.id).toBe(id);
  },
);

zaytraTest(
  {
    sc: ["SC-5763", "SC-637b", "SC-3e26"],
    surfaces: ["Query.files", "Query.file"],
    aspect: "tenant-isolation",
    title: "equal queries of two projects return their own files and change nothing",
  },
  async ({ request, endpoints }) => {
    const libraries = [
      await mediaLibrary(request, endpoints),
      await mediaLibrary(request, endpoints),
    ];
    const files: string[] = [];
    for (const library of libraries) {
      files.push(await library.external({ originalName: "shared name" }));
    }
    const state = () =>
      Promise.all(
        libraries.map(async (library, index) => [
          await library.rows(files[index]!),
          await library.db(
            "SELECT event_id FROM public.domain_events WHERE scope_id=$1 AND event_type LIKE 'file%' ORDER BY 1",
            [library.organizationId],
          ),
          await query(
            endpoints.databases.zaytra_dbos,
            `SELECT workflow_uuid FROM dbos.workflow_status
             WHERE attributes->>'zaytraOrganizationId'=$1
               AND attributes->>'zaytraOperation' LIKE 'media.file%' ORDER BY 1`,
            [library.organizationId],
          ),
        ]),
      );
    const before = await state();
    // The second round reads what the first one could have cached.
    for (let round = 0; round < 2; round++) {
      for (const [index, library] of libraries.entries()) {
        const { files: found } = await graphql(
          request,
          endpoints.gateway,
          LibraryFilesDocument,
          { where: named("shared name") },
          library.owner.headers,
        );
        expect(found).toMatchObject({ totalCount: 1, edges: [{ node: { id: files[index] } }] });
        expect((await library.read(files[index]!))?.id).toBe(files[index]);
        expect(await library.read(files[1 - index]!)).toBeNull();
      }
    }
    expect(await state()).toEqual(before);
  },
);

zaytraTest(
  {
    sc: "SC-b7e4",
    surfaces: ["Query.auditEntries", "Mutation.userUpdate"],
    aspects: ["happy-path", "tenant-isolation"],
    title: "Audit stores a reference to the actor and IAM returns the current user",
  },
  async ({ request, endpoints }) => {
    const { gateway } = endpoints;
    const library = await mediaLibrary(request, endpoints);
    const neighbour = await mediaLibrary(request, endpoints);
    const { user, headers } = library.owner;
    const id = await library.external();
    const history = async (sender = headers) =>
      (
        await graphql(
          request,
          gateway,
          HistoryDocument,
          { first: 10, where: { aggregateId: id } },
          sender,
        )
      ).auditEntries.edges.map(({ node }) => node.actor);
    await expect.poll(history, { timeout: 20000 }).toHaveLength(1);

    const { userUpdate } = await graphql(
      request,
      gateway,
      ActorNameDocument,
      { profile: { firstName: "Renamed", lastName: "Later" } },
      headers,
    );
    expect(userUpdate.userErrors).toEqual([]);
    expect(await history()).toEqual([
      expect.objectContaining({
        user: expect.objectContaining({ id: user.id, firstName: "Renamed", lastName: "Later" }),
      }),
    ]);
    expect(await history(neighbour.owner.headers)).toEqual([]);
  },
);
