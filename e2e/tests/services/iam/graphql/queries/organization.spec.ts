import {
  OrganizationMemberOperationAction as A,
  CountMembersDocument,
  LookupOrganizationDocument,
} from "../../../../../codegen/graphql.js";
import { graphql, graphqlResponse } from "../../../../../fixtures/graphql.js";
import { memberSession, membership } from "../../../../../fixtures/membership.js";
import { expect, zaytraTest } from "../../../../../fixtures/testing.js";

zaytraTest(
  {
    sc: "SC-om13",
    surface: "Query.organization",
    aspect: "happy-path",
    title: "pages the roster independently of domain assignments in both directions",
  },
  async ({ request, endpoints }) => {
    const { owner, roster, project, invite, revoke } = await membership(request, endpoints);
    const u = await memberSession(request, endpoints),
      v = await memberSession(request, endpoints);
    const { domain } = await project();
    const unassigned = await invite(u.user.email, "org", "member");
    await revoke(u.user.id, "org");
    const viewer = await invite(v.user.email, domain, "viewer");
    const first = await roster({ first: 2 });
    expect(first.members.totalCount).toBe(3);
    expect(first.members.edges).toHaveLength(2);
    expect(first.members.pageInfo.hasNextPage).toBe(true);
    const last = (await roster({ first: 2, after: first.members.pageInfo.endCursor })).members;
    expect(last.edges).toHaveLength(1);
    expect(last.totalCount).toBe(3);
    const nodes = [...first.members.edges, ...last.edges].map((e) => e.node);
    expect(nodes.map((n) => n.user.id)).toEqual([owner.user.id, u.user.id, v.user.id]);
    expect(nodes.map((n) => n.isOwner)).toEqual([true, false, false]);
    expect(nodes.slice(1).map((n) => n.id)).toEqual([unassigned.entityId, viewer.entityId]);
    expect(new Set(nodes.map((n) => n.id)).size).toBe(3);
    expect((await roster({ last: 2, before: last.pageInfo.startCursor })).members.edges).toEqual(
      first.members.edges,
    );
    expect((await roster({ first: 1, after: last.pageInfo.endCursor })).members).toMatchObject({
      totalCount: 3,
      edges: [],
    });
    expect(first.membership.members.map((m) => m.user.id)).toEqual([owner.user.id]);
    expect((await project()).members.map((m) => m.user.id).sort()).toEqual(
      [owner.user.id, v.user.id].sort(),
    );
    await revoke(v.user.id, domain);
    expect((await project()).members.map((m) => m.user.id)).toEqual([owner.user.id]);
    expect((await roster()).members.edges.map((e) => e.node)).toEqual(nodes);
  },
);

zaytraTest(
  {
    sc: "SC-cr14",
    surfaces: ["Query.organization", "Query.currentProject"],
    aspect: "happy-path",
    title: "installs both catalogs and assigns the creator",
  },
  async ({ request, endpoints }) => {
    const { owner, roster, project } = await membership(request, endpoints);
    const org = (await roster()).membership;
    const p = await project();
    expect(org.roles.map((r) => r.name).sort()).toEqual(["admin", "member"]);
    expect(p.roles.map((r) => r.name).sort()).toEqual(["admin", "manager", "viewer"]);
    for (const domain of [org, p]) {
      expect(domain.members).toMatchObject([{ role: "admin", user: { id: owner.user.id } }]);
    }
  },
);

zaytraTest(
  {
    sc: "SC-om14",
    surface: "Query.organization",
    aspects: ["auth-forbidden", "tenant-isolation"],
    title: "a project reader and a foreign cursor cannot obtain the roster count",
  },
  async ({ request, endpoints }) => {
    const { owner, invite, project, roster } = await membership(request, endpoints);
    const other = await memberSession(request, endpoints);
    await invite(other.user.email, (await project()).domain, "viewer");
    const cursor = (await roster()).members.pageInfo.endCursor;
    for (const [headers, id, after, code] of [
      [
        { ...owner.headers, authorization: other.headers.authorization },
        owner.organizationId,
        null,
        "FORBIDDEN",
      ],
      [other.headers, other.organizationId, cursor, "BAD_USER_INPUT"],
      [owner.headers, owner.organizationId, "invalid", "BAD_USER_INPUT"],
    ] as const) {
      const response = (
        await graphqlResponse(
          request,
          endpoints.gateway,
          CountMembersDocument,
          { id, after },
          headers,
        )
      ).response;
      expect(response.status()).toBe(200);
      const body = await response.json();
      expect(body.errors).toMatchObject([
        { path: ["organization", "roster"], extensions: { code } },
      ]);
      expect(body.data.organization).toBeNull();
    }
  },
);

zaytraTest(
  {
    sc: ["SC-6kjy", "SC-goba", "SC-fqpg", "SC-0oxh", "SC-ht0l", "SC-vmfq"],
    surface: "Query.organization",
    aspect: "tenant-isolation",
    title: "resolves live membership by name and ID independently of selection",
  },
  async ({ request, endpoints }) => {
    const { owner, id, invite, apply } = await membership(request, endpoints);
    const other = await memberSession(request, endpoints);
    const name = "migration-" + owner.suffix;
    const read = async (headers: Record<string, string> = other.headers) =>
      await graphql(request, endpoints.gateway, LookupOrganizationDocument, { id, name }, headers);
    expect(await read({}), "a client without a session").toEqual({ selected: null, named: null });
    expect(await read()).toEqual({ selected: null, named: null });
    await invite(other.user.email, "org", "member");
    expect(await read()).toEqual({ selected: { id, name }, named: { id, name } });
    await apply({ members: [{ action: A.Remove, remove: { userId: other.user.id } }] });
    expect(await read()).toEqual({ selected: null, named: null });
    const response = (
      await graphqlResponse(
        request,
        endpoints.gateway,
        LookupOrganizationDocument,
        { id: owner.project.id, name: "Bad Slug" },
        owner.headers,
      )
    ).response;
    const body = await response.json();
    expect(body.errors).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          path: ["selected"],
          extensions: expect.objectContaining({ code: "INVALID_ID" }),
        }),
        expect.objectContaining({
          path: ["named"],
          extensions: expect.objectContaining({ code: "BAD_USER_INPUT" }),
        }),
      ]),
    );
  },
);
