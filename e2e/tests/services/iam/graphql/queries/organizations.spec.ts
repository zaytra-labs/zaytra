import { randomUUID } from "node:crypto";
import { encodeGlobalIdByType, GlobalIdEntity, parseGlobalId } from "@zaytra/graphql-global-id";
import {
  OrganizationMemberOperationAction as A,
  OrganizationOrderField,
  OrganizationsPageDocument,
  ProjectPageDocument,
  SortDirection,
  type OrganizationsPageQueryVariables,
} from "../../../../../codegen/graphql.js";
import { query } from "../../../../../fixtures/database.js";
import { graphql, graphqlResponse } from "../../../../../fixtures/graphql.js";
import { memberSession, membership } from "../../../../../fixtures/membership.js";
import { platformUser, session } from "../../../../../fixtures/session.js";
import { expect, zaytraTest } from "../../../../../fixtures/testing.js";

type Fixtures = Parameters<Parameters<typeof zaytraTest>[1]>[0];
type Stand = Pick<Fixtures, "request" | "endpoints">;
type Headers = Record<string, string>;

const emptyConnection = {
  edges: [],
  totalCount: 0,
  pageInfo: { hasNextPage: false, hasPreviousPage: false, startCursor: null, endCursor: null },
};

async function page(
  { request, endpoints }: Stand,
  headers: Headers,
  args: OrganizationsPageQueryVariables,
) {
  const { organizations } = await graphql(
    request,
    endpoints.gateway,
    OrganizationsPageDocument,
    args,
    headers,
  );
  return organizations;
}

const namesOf = ({ edges }: Awaited<ReturnType<typeof page>>) => edges.map(({ node }) => node.name);

/** Invalid arguments fail the aliased field without a partial connection. */
async function refuse(
  { request, endpoints }: Stand,
  headers: Headers,
  args: OrganizationsPageQueryVariables,
  code = "BAD_USER_INPUT",
) {
  const label = JSON.stringify(args).slice(0, 200);
  const { status, body } = await graphqlResponse(
    request,
    endpoints.gateway,
    OrganizationsPageDocument,
    args,
    headers,
  );
  expect(status, label).toBe(200);
  expect(body?.errors, label).toMatchObject([{ path: ["organizations"], extensions: { code } }]);
  expect(body?.data?.organizations, label).toBeUndefined();
}

/** Ready organizations with exact creation times, which the API does not let a client choose. */
async function seedOrganizations(
  { endpoints }: Pick<Stand, "endpoints">,
  userId: string | null,
  rows: readonly { name: string; displayName: string; createdAt: string }[],
) {
  const { business } = endpoints.databases;
  const seeded = [];
  for (const { name, displayName, createdAt } of rows) {
    const [{ id }] = await query(
      business,
      `INSERT INTO iam.organization(name,display_name,created_at,updated_at)
       VALUES ($1,$2,$3,$3) RETURNING id`,
      [name, displayName, createdAt],
    );
    if (userId) {
      await query(
        business,
        "INSERT INTO iam.organization_member(organization_id,user_id) VALUES ($1,$2)",
        [id, parseGlobalId(userId).id],
      );
    }
    seeded.push({ id: encodeGlobalIdByType(id, GlobalIdEntity.Organization), name });
  }
  return seeded;
}

zaytraTest(
  {
    sc: ["SC-260i", "SC-0s91", "SC-75hp", "SC-bof5"],
    surface: "Query.organizations",
    aspects: ["happy-path", "tenant-isolation"],
    title: "the list holds exactly the organizations of the current live memberships",
  },
  async ({ request, endpoints }) => {
    const stand = { request, endpoints };
    const group = await membership(request, endpoints);
    const member = await memberSession(request, endpoints);
    const outsider = await session(request, endpoints);
    const newcomer = await platformUser(request, endpoints);
    const all = { first: 10 };
    expect(await page(stand, newcomer.auth, all), "a user without membership").toEqual(
      emptyConnection,
    );
    expect(await page(stand, {}, all), "a client without a session").toEqual(emptyConnection);

    await group.invite(member.user.email!, "org", "member");
    const shared = `migration-${group.owner.suffix}`;
    const own = `migration-${member.suffix}`;
    for (const headers of [
      member.headers,
      { ...group.owner.headers, authorization: member.headers.authorization },
      { authorization: member.headers.authorization },
    ]) {
      const visible = await page(stand, headers, all);
      expect(namesOf(visible).sort()).toEqual([shared, own].sort());
      expect(visible.totalCount).toBe(2);
    }
    const foreignName = { name: { _eq: `migration-${outsider.suffix}` } };
    expect(await page(stand, member.headers, { ...all, where: foreignName })).toEqual(
      emptyConnection,
    );

    await group.apply({
      members: [{ action: A.Remove, remove: { userId: member.user.id } }],
    });
    const narrowed = await page(stand, member.headers, all);
    expect(namesOf(narrowed)).toEqual([own]);
    expect(narrowed.totalCount).toBe(1);
  },
);

zaytraTest(
  {
    sc: ["SC-b4t3", "SC-guoe", "SC-z1fa"],
    surface: "Query.organizations",
    aspects: ["validation", "tenant-isolation"],
    title: "filters narrow the accessible set and never search beyond it",
  },
  async ({ request, endpoints }) => {
    const stand = { request, endpoints };
    const { user, auth } = await platformUser(request, endpoints);
    const marker = randomUUID();
    const [match, old, excluded, other] = await seedOrganizations(stand, user.id, [
      { name: `a-${marker}`, displayName: "Store", createdAt: "2026-03-01T00:00:00.000Z" },
      { name: `b-${marker}`, displayName: "Store", createdAt: "2025-03-01T00:00:00.000Z" },
      { name: `c-${marker}`, displayName: "Store", createdAt: "2026-03-02T00:00:00.000Z" },
      { name: `d-${marker}`, displayName: "Depot", createdAt: "2026-03-03T00:00:00.000Z" },
    ]);
    const [hidden] = await seedOrganizations(stand, null, [
      { name: `hidden-${marker}`, displayName: "Store", createdAt: "2026-03-01T00:00:00.000Z" },
    ]);
    const filtered = await page(stand, auth, {
      first: 10,
      where: {
        _and: [
          { displayName: { _eq: "Store" } },
          { createdAt: { _gte: "2026-01-01T00:00:00.000Z" } },
          { _or: [{ name: { _contains: marker } }, { name: { _eq: hidden!.name } }] },
          { _not: { name: { _startsWith: "c-" } } },
        ],
      },
    });
    expect(namesOf(filtered)).toEqual([match!.name]);
    expect(filtered.totalCount).toBe(1);
    expect(filtered.edges[0]!.node.id).toBe(match!.id);
    expect(
      namesOf(await page(stand, auth, { first: 10 })),
      "the whole accessible set in the default order",
    ).toEqual([other!.name, excluded!.name, match!.name, old!.name]);

    const byId = await page(stand, auth, {
      first: 10,
      where: { id: { _in: [match!.id, hidden!.id] } },
    });
    expect(namesOf(byId)).toEqual([match!.name]);
    expect(byId.totalCount).toBe(1);
    for (const broken of ["broken", encodeGlobalIdByType(randomUUID(), GlobalIdEntity.Project)]) {
      const where = { id: { _in: [match!.id, broken] } };
      await refuse(stand, auth, { first: 10, where }, "INVALID_ID");
    }

    let deep: NonNullable<OrganizationsPageQueryVariables["where"]> = {
      name: { _eq: match!.name },
    };
    for (let depth = 0; depth < 7; depth++) {
      deep = { _not: deep };
    }
    await refuse(stand, auth, { first: 10, where: deep });
    const wide = Array.from({ length: 101 }, (_, i) => ({ name: { _neq: `name-${i}` } }));
    await refuse(stand, auth, { first: 10, where: { _and: wide } });
  },
);

zaytraTest(
  {
    sc: ["SC-tvvl", "SC-tiht"],
    surface: "Query.organizations",
    aspects: ["happy-path", "validation"],
    title: "a page has an explicit bounded size and a cursor of this connection",
  },
  async ({ request, endpoints }) => {
    const stand = { request, endpoints };
    const owner = await session(request, endpoints);
    const seeded = await seedOrganizations(
      stand,
      owner.user.id,
      Array.from({ length: 21 }, (_, i) => ({
        name: `page-${i}-${owner.suffix}`,
        displayName: "Page",
        // The organization of the session is newer than every seeded one.
        createdAt: new Date(Date.UTC(2020, 0, 1, 0, 60 - i)).toISOString(),
      })),
    );
    const names = [`migration-${owner.suffix}`, ...seeded.map(({ name }) => name)];
    const first = await page(stand, owner.headers, { first: 20 });
    expect(namesOf(first)).toEqual(names.slice(0, 20));
    expect(first.totalCount).toBe(22);
    expect(first.pageInfo).toMatchObject({ hasNextPage: true, hasPreviousPage: false });
    for (const size of [{ first: 100 }, { last: 100 }]) {
      expect(namesOf(await page(stand, owner.headers, size))).toEqual(names);
    }

    const cursor = first.pageInfo.endCursor;
    const { projects } = await graphql(
      request,
      endpoints.gateway,
      ProjectPageDocument,
      { organizationId: owner.organizationId, first: 1 },
      owner.headers,
    );
    for (const args of [
      {},
      { first: null, last: null },
      { first: 0 },
      { last: 0 },
      { first: -1 },
      { first: 101 },
      { last: 101 },
      { first: 1, last: 1 },
      { last: 1, after: cursor },
      { first: 1, before: cursor },
      { first: 1, after: cursor, before: cursor },
      { first: 1, after: "broken" },
      { last: 1, before: "broken" },
      { first: 1, after: projects.pageInfo.endCursor },
    ]) {
      await refuse(stand, owner.headers, args);
    }
  },
);

zaytraTest(
  {
    sc: ["SC-gwsp", "SC-yn9f", "SC-tran", "SC-q4ye", "SC-lbue"],
    surface: "Query.organizations",
    aspects: ["happy-path", "validation", "tenant-isolation"],
    title: "ordered pages neither repeat nor skip and their cursors bind one reader and filter",
  },
  async ({ request, endpoints }) => {
    const stand = { request, endpoints };
    const { user, auth } = await platformUser(request, endpoints);
    const other = await platformUser(request, endpoints);
    const suffix = randomUUID();
    const createdAt = "2026-02-01T00:00:00.000Z";
    const seeded = await seedOrganizations(
      stand,
      user.id,
      [1, 2, 3, 4, 5].map((i) => ({ name: `tie-${i}-${suffix}`, displayName: "Tie", createdAt })),
    );
    // Equal creation times leave the stable ID as the only order.
    const uuid = (id: string) => parseGlobalId(id).id;
    const ordered = seeded.toSorted((a, b) => (uuid(a.id) < uuid(b.id) ? -1 : 1));
    const names = ordered.map(({ name }) => name);
    const read = async (args: OrganizationsPageQueryVariables, start: number, end: number) => {
      const result = await page(stand, auth, args);
      expect(namesOf(result)).toEqual(names.slice(start, end));
      expect(result.totalCount).toBe(5);
      expect(result.pageInfo).toEqual({
        hasPreviousPage: start > 0,
        hasNextPage: end < 5,
        startCursor: result.edges[0]!.cursor,
        endCursor: result.edges.at(-1)!.cursor,
      });
      return result.pageInfo;
    };
    const orderBy = [
      { field: OrganizationOrderField.DisplayName, direction: SortDirection.Desc },
      { field: OrganizationOrderField.CreatedAt, direction: SortDirection.Asc },
    ];
    for (const order of [{}, { orderBy: [] }, { orderBy }]) {
      const first = await read({ first: 2, ...order }, 0, 2);
      const second = await read({ first: 2, after: first.endCursor, ...order }, 2, 4);
      await read({ first: 2, after: second.endCursor, ...order }, 4, 5);
      const last = await read({ last: 2, ...order }, 3, 5);
      const previous = await read({ last: 2, before: last.startCursor, ...order }, 1, 3);
      await read({ last: 2, before: previous.startCursor, ...order }, 0, 1);
    }

    const { endCursor: after } = await read({ first: 2 }, 0, 2);
    await refuse(stand, other.auth, { first: 2, after });
    await refuse(stand, auth, { first: 2, after, where: { displayName: { _eq: "Tie" } } });
    await refuse(stand, auth, { first: 2, after, orderBy });
    const [byName, byCreation] = orderBy;
    await refuse(stand, auth, { first: 2, orderBy: [byName!, byName!] });
    await refuse(stand, auth, {
      first: 2,
      orderBy: [
        ...Object.values(OrganizationOrderField).map((field) => ({
          field,
          direction: SortDirection.Asc,
        })),
        byCreation!,
      ],
    });

    // Lose the third organization and gain an older one between two pages.
    await query(
      endpoints.databases.business,
      "DELETE FROM iam.organization_member WHERE organization_id=$1 AND user_id=$2",
      [uuid(ordered[2]!.id), uuid(user.id)],
    );
    const [gained] = await seedOrganizations(stand, user.id, [
      { name: `late-${suffix}`, displayName: "Late", createdAt: "2026-01-01T00:00:00.000Z" },
    ]);
    const rest = await page(stand, auth, { first: 10, after });
    expect(namesOf(rest)).toEqual([names[3], names[4], gained!.name]);
    expect(rest.totalCount).toBe(5);
  },
);
