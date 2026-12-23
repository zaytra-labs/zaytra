import { randomUUID } from "node:crypto";
import { expect, it, jest } from "@jest/globals";
import { encodeGlobalIdByType, GlobalIdEntity } from "@zaytra/graphql-global-id";
import { adminContextSubject } from "@zaytra/request-context";
import { graphql } from "graphql";
import { runWithContext, type ServiceContext } from "../context/index.js";
import { Loader } from "../loaders/Loader.js";
import type { ApplicationKey } from "../repositories/ApplicationRepository.js";
import type { Repository } from "../repositories/Repository.js";
import { adminSchema } from "./support/adminSchema.js";

const schema = adminSchema();
const org = randomUUID();
const actor = randomUUID();
const app = randomUUID();
const orgId = encodeGlobalIdByType(org, GlobalIdEntity.Organization);
const appId = encodeGlobalIdByType(app, GlobalIdEntity.Application);
const project = { id: randomUUID(), organizationId: org, name: "shop" };
const page = {
  edges: [],
  totalCount: 0,
  pageInfo: { hasNextPage: false, hasPreviousPage: false, startCursor: null, endCursor: null },
};
const permissions = [{ domain: "org", resource: "org.applications", action: "read" }];

function request(claims: Record<string, unknown> | null = {}, signedIn = true) {
  const authorize = jest.fn(async (_input: unknown) => ({
    kind: "ready",
    snapshot: { organizationId: org, subjects: [{ userId: actor, membership: { userId: actor } }] },
  }));
  const organizations = jest.fn(
    async (ids: readonly string[]) => new Map(ids.map((id) => [id, { id, name: "store" }])),
  );
  const records = jest.fn(async (keys: readonly ApplicationKey[]) =>
    keys.flatMap(({ id, organizationId }) =>
      id === app && organizationId === org ? [{ id, organizationId, name: "store-front" }] : [],
    ),
  );
  const connections = jest.fn(async (inputs: readonly unknown[]) =>
    inputs.map(() => ({
      ...page,
      edges: [{ nodeId: app, cursor: "edge-1" }],
      totalCount: 1,
    })),
  );
  const projects = jest.fn(async (_id: string, _scope: unknown, _input: unknown) => page);
  const repo = {
    authorization: { readCurrent: authorize },
    organization: { findByIds: organizations },
    application: { getByKeys: records, getConnections: connections },
    project: { getConnection: projects },
  } as unknown as Repository;
  const ctx = {
    currentUser: signedIn ? { id: actor, sessionId: "session", data: null } : null,
    adminContext:
      claims === null
        ? undefined
        : {
            sub: adminContextSubject(actor),
            user: { id: actor },
            sessionId: "session",
            organizationId: org,
            permissions,
            isOrganizationOwner: false,
            project,
            ...claims,
          },
    kernel: { repository: repo },
    loaders: new Loader(repo, org),
    requestId: randomUUID(),
  } as unknown as ServiceContext;
  function execute(source: string, variableValues?: Record<string, unknown>) {
    return runWithContext(ctx, () =>
      graphql({ schema, contextValue: ctx, source, variableValues }),
    );
  }
  return { execute, authorize, organizations, records, connections, projects };
}

it("SC-otlu SC-ptof SC-fq2w keeps anonymous results independent of a project field error", async () => {
  const client = request(null, false);
  const result = await client.execute(
    `query Viewer($id:ID!) {
    viewer: currentUser { id }
    selected: currentProject { id }
    tenant: organization(by:{id:$id}) { id }
    can: authorizationCheck(input:{organizationId:$id,domain:"org",resource:"org.profile",action:"read"}) { allowed }
  }`,
    { id: orgId },
  );
  expect(result.data).toEqual({
    viewer: null,
    selected: null,
    tenant: null,
    can: { allowed: false },
  });
  expect(result.errors).toMatchObject([
    { path: ["selected"], extensions: { code: "UNAUTHENTICATED" } },
  ]);
  expect(client.authorize).not.toHaveBeenCalled();
  expect(client.organizations).not.toHaveBeenCalled();
  expect(client.records).not.toHaveBeenCalled();
  expect(client.projects).not.toHaveBeenCalled();
});

it("SC-q2u7 SC-k2f8 SC-r7m5 rejects inconsistent claims before parsing project selectors or pagination", async () => {
  for (const [claims, signedIn] of [
    [null, false],
    [{}, false],
    [null, true],
    [{ sub: "other" }, true],
    [{ sessionId: "other" }, true],
    [{ project: { ...project, organizationId: randomUUID() } }, true],
  ] as const) {
    const client = request(claims, signedIn);
    for (const selection of [
      "selected: currentProject { id }",
      'selected: projects(organizationId:"bad",first:0,after:"bad"){totalCount}',
    ]) {
      const result = await client.execute("query Projects { " + selection + " }");
      expect(result.errors).toMatchObject([
        { path: ["selected"], extensions: { code: "UNAUTHENTICATED" } },
      ]);
    }
    expect(client.projects).not.toHaveBeenCalled();
  }
});

it("SC-v2k7 separates organization-wide project access and the selected project", async () => {
  const query = `query ProjectList($id:ID!,$first:Int!){list: projects(organizationId:$id,first:$first){totalCount}}`;
  for (const [permission, scope] of [
    [{ domain: "org", resource: "org.projects", action: "read" }, { kind: "organization" }],
    [
      { domain: "project:" + project.id, resource: "project.profile", action: "read" },
      { kind: "project", projectId: project.id },
    ],
  ] as const) {
    const c = request({ permissions: [permission] });
    expect((await c.execute(query, { id: orgId, first: 0 })).errors).toMatchObject([
      { path: ["list"], extensions: { code: "BAD_USER_INPUT" } },
    ]);
    expect(c.projects).not.toHaveBeenCalled();
    expect((await c.execute(query, { id: orgId, first: 1 })).errors).toBeUndefined();
    expect(c.projects).toHaveBeenCalledWith(org, scope, expect.objectContaining({ first: 1 }), {
      cache: "no-store",
    });
  }
});

it("SC-5van SC-kzwm SC-6zpw SC-gq34 SC-r2cz SC-fqpg rejects ambiguous keys and malformed IDs at the alias before storage", async () => {
  for (const by of [
    {},
    { id: null },
    { id: "" },
    { name: "" },
    { name: " Store " },
    { name: "Store" },
    { id: orgId, name: "store" },
    { id: orgId, name: null },
    { id: org },
    { id: appId },
  ]) {
    const c = request();
    const result = await c.execute(
      "query Lookup($by: OrganizationLookupInput!){selected:organization(by:$by){id}}",
      { by },
    );
    const code = by.id === org || by.id === appId ? "INVALID_ID" : "BAD_USER_INPUT";
    expect(result.errors).toMatchObject([{ path: ["selected"], extensions: { code } }]);
    expect(result.data).toEqual({ selected: null });
    expect(c.authorize).not.toHaveBeenCalled();
    expect(c.organizations).not.toHaveBeenCalled();
  }
});

it("SC-50i1 SC-0zlw batches the same typed application behind both selectors and a connection", async () => {
  const c = request();
  const result = await c.execute(
    `query ReadRealm($id:ID!, $app:ID!) {
    byId: organization(by:{id:$id}) { id realm:application(id:$app){ id name } }
    named: organization(by:{name:"store"}) {
      id applications(first:1) { edges { node { id name } } totalCount }
    }
  }`,
    { id: orgId, app: appId },
  );
  expect(result.errors).toBeUndefined();
  const realm = { id: appId, name: "store-front" };
  expect(result.data).toEqual({
    byId: { id: orgId, realm },
    named: { id: orgId, applications: { totalCount: 1, edges: [{ node: realm }] } },
  });
  expect(c.authorize).toHaveBeenCalledWith(
    expect.objectContaining({ tenant: { kind: "organizationName", organizationName: "store" } }),
  );
  expect(c.authorize).toHaveBeenCalledWith(
    expect.objectContaining({ tenant: { kind: "organizationId", organizationId: org } }),
  );
  expect(c.organizations).toHaveBeenCalledTimes(1);
  expect(c.records).toHaveBeenCalledTimes(1);
  expect(c.records).toHaveBeenCalledWith([{ id: app, organizationId: org }]);
  expect(c.connections).toHaveBeenCalledTimes(1);
});

it("SC-jdc8 SC-o2ee SC-taqm SC-o43q SC-xp35 hides the single result and refuses the list before loading", async () => {
  for (const claims of [{ permissions: [] }, { organizationId: randomUUID(), project: null }]) {
    const c = request(claims);
    const result = await c.execute(
      `query ReadRealm($app:ID!) {
      selected:organization(by:{name:"store"}) { realm: application(id:$app) {id} }
      parent:organization(by:{name:"store"}) { denied:applications(first:1) {totalCount} }
    }`,
      { app: appId },
    );
    expect(result.data).toEqual({ selected: { realm: null }, parent: null });
    expect(result.errors).toMatchObject([
      { path: ["parent", "denied"], extensions: { code: "FORBIDDEN" } },
    ]);
    expect(c.connections).not.toHaveBeenCalled();
    expect(c.records).not.toHaveBeenCalled();
  }
});

it("SC-6jlh federated application references use the verified tenant and the requested identity", async () => {
  const query = `query Reference($keys:[_Any!]!){_entities(representations:$keys){... on Application{id name}}}`;
  const keys = [appId, encodeGlobalIdByType(randomUUID(), GlobalIdEntity.Application)].map(
    (id) => ({
      __typename: "Application",
      id,
      organizationId: randomUUID(),
      applicationsReadAuthorized: true,
    }),
  );
  const denied = request({ permissions: [] });
  expect((await denied.execute(query, { keys })).data).toEqual({ _entities: [null, null] });
  expect(denied.records).not.toHaveBeenCalled();
  const c = request();
  const result = await c.execute(query, { keys });
  expect(result.errors).toBeUndefined();
  expect(result.data).toEqual({ _entities: [{ id: appId, name: "store-front" }, null] });
  expect(c.records).toHaveBeenCalledTimes(1);
  expect(c.records.mock.calls[0]![0].every((key) => key.organizationId === org)).toBe(true);
});
