import { test, expect } from "../../../fixtures/api.js";
import { graphql } from "../../../fixtures/graphql.js";
import { CurrentDocument, SessionsDocument } from "../../../codegen/graphql.js";

test("SC-bzqg anonymous current query does not reveal the user", async ({ request, endpoints }) => {
  const data = await graphql(request, endpoints.gateway, CurrentDocument, {});
  expect(data).toEqual({ userQuery: { current: null } });
});

test("SC-a50t anonymous mySessions query returns an empty list", async ({ request, endpoints }) => {
  const data = await graphql(request, endpoints.gateway, SessionsDocument, {});
  expect(data).toEqual({ userQuery: { mySessions: [] } });
});
