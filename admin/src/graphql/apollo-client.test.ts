import { describe, expect, it, vi } from "vitest";
import { gql } from "@apollo/client";
import { getOrganizationIdFromUrl, makeClient, routeContext, selectTenant } from "./apollo-client";
vi.mock("@/runtime-config/client", () => ({
  getAdminRuntimeConfig: () => ({ graphql: { endpoint: "/graphql" } }),
}));

const byKey = gql`
  query OrganizationCache($by: OrganizationLookupInput!) {
    organization(by: $by) {
      id
      name
    }
  }
`;
const list = gql`
  query OrganizationsCache($first: Int!, $after: String, $where: OrganizationWhereInput) {
    organizations(first: $first, after: $after, where: $where) {
      totalCount
    }
  }
`;

describe("Workspace cache boundaries", () => {
  it("distinguishes workspace routes and project contexts", () => {
    expect(routeContext("/ops/graphql/files")).toEqual({ organization: "ops", project: "graphql" });
    expect(routeContext("/workspace/acme")).toEqual({ organization: "acme", project: null });
    expect(routeContext("/acme/a/files")).toEqual({ organization: "acme", project: "a" });
    expect(routeContext("/acme/a/files")).not.toEqual(routeContext("/acme/b/files"));
    expect(routeContext("/acme/a/files")).not.toEqual(routeContext("/other/a/files"));
  });

  it("normalizes by immutable id and discards the old route on rename", () => {
    const cache = makeClient().cache;
    const write = (by: { id?: string; name?: string }, name: string) =>
      cache.writeQuery({
        query: byKey,
        variables: { by },
        data: { organization: { __typename: "Organization", id: "1", name } },
      });
    const read = (by: { id?: string; name?: string }) =>
      cache.readQuery({ query: byKey, variables: { by } });
    write({ name: "old" }, "old");
    write({ id: "1" }, "new");
    expect(read({ name: "old" })).toBeNull();
    expect(read({ id: "1" })).toMatchObject({ organization: { name: "new" } });
    write({ name: "new" }, "new");
    expect(read({ name: "new" })).toEqual(read({ id: "1" }));
  });

  it("keeps the selected organization after a rename until the route changes", () => {
    const cache = makeClient().cache;
    const write = (name: string) =>
      cache.writeQuery({
        query: byKey,
        variables: { by: { name } },
        data: { organization: { __typename: "Organization", id: "1", name } },
      });
    selectTenant(cache, routeContext("/workspace/old"));
    expect(getOrganizationIdFromUrl(cache)).toBeNull();
    write("old");
    expect(getOrganizationIdFromUrl(cache)).toBe("1");
    write("new");
    expect(getOrganizationIdFromUrl(cache)).toBe("1");
    selectTenant(cache, routeContext("/workspace/other"));
    expect(getOrganizationIdFromUrl(cache)).toBeNull();
  });

  it("keeps pages separate by cursor and where, and clears user-dependent data on exit", async () => {
    const client = makeClient();
    const variables = { first: 1, where: { name: { _eq: "acme" } } };
    client.writeQuery({
      query: list,
      variables,
      data: { organizations: { __typename: "OrganizationConnection", totalCount: 1 } },
    });
    expect(
      client.readQuery({ query: list, variables: { ...variables, after: "another" } }),
    ).toBeNull();
    expect(client.readQuery({ query: list, variables: { first: 1 } })).toBeNull();
    expect(client.readQuery({ query: list, variables })).toBeTruthy();
    await client.clearStore();
    expect(client.readQuery({ query: list, variables })).toBeNull();
  });
});
