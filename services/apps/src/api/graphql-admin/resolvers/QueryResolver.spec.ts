import { randomUUID } from "node:crypto";
import { afterEach, expect, it, jest } from "@jest/globals";
import { encodeGlobalIdByType, GlobalIdEntity } from "@zaytra/graphql-global-id";
import { buildSchema, graphql } from "graphql";
import { ServiceContext } from "../../../context/types.js";
import { AuthProvider } from "../../../kernel/Authorizable.js";
import { resolvers } from "./index.js";

const schema = buildSchema(`
  type Query { adminExtensions: [Extension!]! appInstallation(id: ID!): Installation }
  type Extension { key: String! installationId: ID }
  type Installation { id: ID! }
`);
for (const field of ["adminExtensions", "appInstallation"] as const) {
  schema.getQueryType()!.getFields()[field]!.resolve = resolvers.Query[field] as never;
}

afterEach(() => {
  jest.restoreAllMocks();
});

it("SC-gq43 shows an extension with satisfied grants to a user without catalog access", async () => {
  const authorize = jest
    .spyOn(AuthProvider.prototype, "authorize")
    .mockImplementation(async ({ resource }) => resource === "project.profile");
  const id = randomUUID();
  const load = jest.fn(async () => ({ id }));
  const extension = (code: string, resource: string) => ({
    key: `app:${code}`,
    owner: { kind: "app", code },
    slots: [],
    modals: [],
    page: { module: "./page" },
    requiredPermissions: [{ resource, action: "read" }],
  });
  const contextValue = new ServiceContext({
    requestId: "request",
    requestTimestamp: 0,
    project: { id: randomUUID(), organizationId: randomUUID() } as never,
    user: { id: "user" } as never,
    adminExtensions: [
      extension("own-grants", "project.profile"),
      extension("catalog-grants", "project.apps"),
    ] as never,
    loaders: {
      installation: { load },
      installationByAppCode: {
        load: async () => ({ id, status: "ACTIVE", installedVersion: "1.0.0" }),
      },
      scopesByInstallation: { load: async () => [] },
    } as never,
    broker: {} as never,
    repository: {} as never,
    installations: {} as never,
    secrets: {} as never,
    runtimes: {} as never,
  });
  const installationId = encodeGlobalIdByType(id, GlobalIdEntity.AppInstallation);
  const read = (source: string) =>
    graphql({ schema, source, contextValue, variableValues: { id: installationId } });

  const extensions = await read("{ adminExtensions { key installationId } }");
  expect(extensions.errors).toBeUndefined();
  expect(extensions.data).toEqual({ adminExtensions: [{ key: "app:own-grants", installationId }] });

  const catalog = await read("query ($id: ID!) { appInstallation(id: $id) { id } }");
  expect(catalog.data?.appInstallation ?? null).toBeNull();
  expect(load).not.toHaveBeenCalled();
  expect(authorize).toHaveBeenCalledWith(
    expect.objectContaining({ resource: "project.apps", action: "read" }),
  );
});
