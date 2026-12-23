import {
  decodeGlobalIdByType,
  encodeGlobalIdByType,
  GlobalIdEntity,
} from "@zaytra/graphql-global-id";
import type { APIRequestContext } from "@playwright/test";
import { randomUUID } from "node:crypto";
import {
  ApplicationByAliasDocument,
  ApplicationCreateDocument,
  ApplicationLifecycleAction,
  ApplicationLifecycleStatus as Status,
  ApplicationOrderField as Field,
  ApplicationPageDocument,
  ApplicationPageMemberCursorDocument,
  ApplicationUpdateDocument,
  SortDirection as Direction,
  type ApplicationPageQueryVariables,
} from "../../codegen/graphql.js";
import { applicationRealm } from "../../fixtures/application-realm.js";
import { query } from "../../fixtures/database.js";
import { graphql, graphqlResponse } from "../../fixtures/graphql.js";
import { session } from "../../fixtures/session.js";
import { expect, zaytraTest } from "../../fixtures/testing.js";

const SURFACE = "Query.organization";

type Page = Omit<ApplicationPageQueryVariables, "by">;

const internalId = (id: string) => decodeGlobalIdByType(id, GlobalIdEntity.Application);

/** The applications of one organization, as its owner reads and changes them. */
async function catalog(request: APIRequestContext, endpoints: { gateway: string; iam: string }) {
  const { organizationId, headers } = await session(request, endpoints);
  const { gateway } = endpoints;
  const by = { id: organizationId };

  const create = async (displayName: string) => {
    const { application, userErrors } = (
      await graphql(
        request,
        gateway,
        ApplicationCreateDocument,
        { input: { organizationId, name: "app-" + randomUUID(), displayName } },
        headers,
      )
    ).applicationCreate;
    expect(userErrors).toEqual([]);
    return application!.id;
  };
  const archive = async (applicationId: string) => {
    const { operationResults, userErrors } = (
      await graphql(
        request,
        gateway,
        ApplicationUpdateDocument,
        {
          organizationId,
          applicationId,
          operations: { lifecycle: { action: ApplicationLifecycleAction.Archive } },
        },
        headers,
      )
    ).applicationUpdate;
    expect(userErrors).toEqual([]);
    expect(operationResults.every(({ applied }) => applied)).toBe(true);
  };
  const list = async (variables: Page) => {
    const { apps } = await graphql(
      request,
      gateway,
      ApplicationPageDocument,
      { by, ...variables },
      headers,
    );
    const { edges, pageInfo, totalCount } = apps!.list;
    return {
      edges,
      pageInfo,
      totalCount,
      nodes: edges.map(({ node }) => node),
      ids: edges.map(({ node }) => node.id),
    };
  };
  /** The list fails and returns nothing about the set. */
  const reject = async (variables: Page) => {
    const { status, body } = await graphqlResponse(
      request,
      gateway,
      ApplicationPageDocument,
      { by, ...variables },
      headers,
    );
    const label = JSON.stringify(variables);
    expect(status, label).toBe(200);
    expect(body?.errors, label).toHaveLength(1);
    const error = body!.errors![0]!;
    expect(error.extensions?.code, label).toBe("BAD_USER_INPUT");
    expect(body?.data?.apps?.list, label).toBeFalsy();
    return error;
  };
  const read = async (id: string) =>
    (await graphql(request, gateway, ApplicationByAliasDocument, { by, id }, headers)).apps!.realm;
  return { organizationId, headers, by, create, archive, list, reject, read };
}

zaytraTest(
  {
    sc: ["SC-khcu", "SC-0i25", "SC-j7na", "SC-g5ds", "SC-pssk", "SC-zmpk"],
    surfaces: [SURFACE, "Mutation.applicationCreate"],
    aspects: ["happy-path", "tenant-isolation", "validation"],
    title: "search and status select applications of one organization in every lifecycle state",
  },
  async ({ request, endpoints }) => {
    const shop = await catalog(request, endpoints);
    const foreign = await catalog(request, endpoints);
    const word = "Boutique-" + randomUUID().slice(0, 8);
    const active = await shop.create(`${word} front`);
    const archived = await shop.create(`Old ${word}`);
    const other = await shop.create("Warehouse");
    await shop.archive(archived);
    const hidden = await foreign.create(`${word} front`);

    const search = `  ${word.toUpperCase()} `;
    const found = await shop.list({ first: 20, where: { search, status: [Status.Active] } });
    expect(found).toMatchObject({ ids: [active], totalCount: 1 });
    const secondArchived = await shop.create(`Older ${word}`);
    await shop.archive(secondArchived);
    const old = await shop.list({ first: 1, where: { status: [Status.Archived] } });
    expect(old).toMatchObject({ ids: [secondArchived], totalCount: 2 });
    expect(old.pageInfo.hasNextPage).toBe(true);

    const everything = await shop.list({ first: 20 });
    expect(everything.ids.toSorted()).toEqual([active, archived, other, secondArchived].toSorted());
    expect(everything.ids).not.toContain(hidden);
    for (const status of [
      [],
      [Status.Active, Status.Archived],
      [Status.Archived, Status.Active, Status.Active],
    ]) {
      expect(await shop.list({ first: 20, where: { status } })).toEqual(everything);
    }

    for (const node of everything.nodes) {
      const isArchived = [archived, secondArchived].includes(node.id);
      expect(node).toMatchObject({
        organizationId: shop.organizationId,
        status: isArchived ? Status.Archived : Status.Active,
        archivedAt: isArchived ? expect.any(String) : null,
      });
      expect(await shop.read(node.id)).toEqual(node);
    }

    // The limit counts code points after trimming, not UTF-16 units.
    const longest = "\u{1F600}".repeat(256);
    expect(await shop.list({ first: 20, where: { search: ` ${longest} ` } })).toEqual({
      edges: [],
      nodes: [],
      ids: [],
      totalCount: 0,
      pageInfo: {
        hasNextPage: false,
        hasPreviousPage: false,
        startCursor: null,
        endCursor: null,
      },
    });
    const tooLong = await shop.reject({ first: 20, where: { search: longest + "a" } });
    expect(tooLong.path).toEqual(["apps", "list"]);
  },
);

zaytraTest(
  {
    sc: ["SC-88pq", "SC-775v", "SC-qtae", "SC-u6rf", "SC-pn4d", "SC-m3hu"],
    surface: SURFACE,
    aspects: ["happy-path", "tenant-isolation", "validation"],
    title: "pages follow a stable order and accept only a cursor of the same request",
  },
  async ({ request, endpoints }) => {
    const shop = await catalog(request, endpoints);
    const foreign = await catalog(request, endpoints);
    const created: string[] = [];
    for (let index = 0; index < 5; index++) {
      created.push(await shop.create(`Shop ${index}`));
    }
    await foreign.create("Shop 0");
    await foreign.create("Shop 1");
    const newestFirst = created.toReversed();

    const first = await shop.list({ first: 20 });
    expect(first).toMatchObject({
      ids: newestFirst,
      totalCount: 5,
      pageInfo: {
        hasNextPage: false,
        hasPreviousPage: false,
        startCursor: first.edges[0]!.cursor,
        endCursor: first.edges[4]!.cursor,
      },
    });
    expect((await shop.list({ first: 100 })).ids).toEqual(newestFirst);
    expect((await shop.list({ last: 100 })).ids).toEqual(newestFirst);
    expect((await shop.list({ first: 20, orderBy: [] })).ids).toEqual(newestFirst);

    /** Reads all pages forward and checks their flags, cursors and counts. */
    const walk = async (size: number, variables: Page = {}) => {
      const pages = [];
      let after: string | null | undefined;
      do {
        const page = await shop.list({ ...variables, first: size, after });
        expect(page.totalCount).toBe(5);
        expect(page.ids.length).toBeLessThanOrEqual(size);
        expect(page.pageInfo).toMatchObject({
          hasPreviousPage: pages.length > 0,
          startCursor: page.edges[0]!.cursor,
          endCursor: page.edges.at(-1)!.cursor,
        });
        pages.push(page);
        after = page.pageInfo.hasNextPage ? page.pageInfo.endCursor : null;
      } while (after && pages.length < 10);
      return pages;
    };
    const pages = await walk(2);
    expect(pages.map(({ ids }) => ids.length)).toEqual([2, 2, 1]);
    expect(pages.flatMap(({ ids }) => ids)).toEqual(newestFirst);

    const cursor = pages[0]!.pageInfo.endCursor!;
    for (const invalid of [
      {},
      { first: 1, last: 1 },
      { first: 0 },
      { first: -1 },
      { last: 0 },
      { first: 101 },
      { last: 101 },
      { first: 1, before: cursor },
      { last: 1, after: cursor },
      { first: 1, after: cursor, before: cursor },
    ]) {
      await shop.reject(invalid);
    }

    const { organization } = await graphql(
      request,
      endpoints.gateway,
      ApplicationPageMemberCursorDocument,
      { by: shop.by },
      shop.headers,
    );
    const memberCursor = organization!.members.pageInfo.endCursor!;
    expect(memberCursor).toBeTruthy();
    const foreignCursor = (await foreign.list({ first: 1 })).pageInfo.endCursor!;
    const byName = [{ field: Field.Name, direction: Direction.Asc }];
    for (const variables of [
      { after: "not-a-cursor" },
      { after: memberCursor },
      { after: foreignCursor },
      { after: cursor, where: { search: "Shop" } },
      { after: cursor, where: { status: [Status.Active] } },
      { after: cursor, orderBy: byName },
    ]) {
      await shop.reject({ first: 2, ...variables });
    }
    const createdAt = { field: Field.CreatedAt, direction: Direction.Asc };
    await shop.reject({
      first: 2,
      orderBy: [createdAt, { ...createdAt, direction: Direction.Desc }],
    });
    await shop.reject({
      first: 2,
      orderBy: [Field.Name, Field.DisplayName, Field.CreatedAt, Field.UpdatedAt, Field.Name].map(
        (field) => ({ field, direction: Direction.Asc }),
      ),
    });

    await query(
      endpoints.databases.business,
      "UPDATE iam.application SET created_at='2026-01-01T00:00:00Z' WHERE id=ANY($1::uuid[])",
      [created.map(internalId)],
    );
    const orderBy = [createdAt];
    const tied = await walk(1, { orderBy });
    expect(tied.flatMap(({ ids }) => ids).map(internalId)).toEqual(
      created.map(internalId).toSorted(),
    );
    const repeated = await shop.list({ first: 1, orderBy });
    expect(repeated.edges.map(({ cursor }) => cursor)).toEqual(
      tied[0]!.edges.map(({ cursor }) => cursor),
    );
    expect(repeated.ids).toEqual(tied[0]!.ids);
  },
);

zaytraTest(
  {
    sc: ["SC-uao1", "SC-e21l", "SC-cbcf", "SC-12bf"],
    surface: SURFACE,
    aspects: ["validation", "auth-unauthenticated"],
    title: "a wrong ID fails at its alias and an application token opens no organization",
  },
  async ({ request, endpoints }) => {
    const realm = await applicationRealm(request, endpoints);
    const { organizationId, headers } = realm.owner;
    const { id } = realm.app;
    const readAs = (requestHeaders: Record<string, string>, by: string, application: string) =>
      graphqlResponse(
        request,
        endpoints.gateway,
        ApplicationByAliasDocument,
        { by: { id: by }, id: application },
        requestHeaders,
      );
    // The application ID is wrong too, but the organization ID is checked first.
    for (const by of ["corrupted", id]) {
      const { body } = await readAs(headers, by, "corrupted");
      expect(body?.errors).toHaveLength(1);
      expect(body!.errors![0]).toMatchObject({
        path: ["apps"],
        extensions: { code: "INVALID_ID" },
      });
      expect(body?.data?.apps).toBeFalsy();
    }
    const userId = encodeGlobalIdByType(internalId(id), GlobalIdEntity.ApplicationUser);
    for (const application of ["corrupted", userId, organizationId]) {
      const { body } = await readAs(headers, organizationId, application);
      expect(body?.errors).toHaveLength(1);
      expect(body!.errors![0]).toMatchObject({
        path: ["apps", "realm"],
        extensions: { code: "INVALID_ID" },
      });
      expect(body?.data?.apps?.realm).toBeFalsy();
    }

    const tokens = await realm.tokens("sign-up", realm.newUser());
    const application = { ...headers, authorization: `Bearer ${tokens.access_token}` };
    const denied = [
      await readAs(application, organizationId, id),
      await graphqlResponse(
        request,
        endpoints.gateway,
        ApplicationPageDocument,
        { by: { id: organizationId }, first: 20 },
        application,
      ),
    ];
    for (const { status, body } of denied) {
      expect(status).toBe(401);
      expect(body?.errors?.[0]?.extensions?.code).toBe("TOKEN_INVALID");
      expect(body?.data).toBeFalsy();
    }
    expect((await readAs(headers, organizationId, id)).body?.data?.apps?.realm?.id).toBe(id);
  },
);
