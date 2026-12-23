import { platformOAuth } from "./platform-oauth.js";
import { randomUUID } from "node:crypto";
import type { APIRequestContext } from "@playwright/test";
import { expect } from "./api.js";
import { graphql } from "./graphql.js";
import {
  CurrentDocument,
  OrganizationCreateDocument,
  ProjectCreateDocument,
} from "../codegen/graphql.js";

interface Endpoints {
  gateway: string;
  iam: string;
}

export async function platformUser(request: APIRequestContext, { gateway, iam }: Endpoints) {
  const account = await platformOAuth(request, iam);
  const { tokens } = await account.register();
  const token: string = tokens.access_token;
  const auth = { authorization: `Bearer ${token}` };
  const { currentUser: current } = await graphql(request, gateway, CurrentDocument, {}, auth);
  expect(current?.email).toBe(account.email);
  const { email, password } = account;
  return { token, auth, user: current!, account: { email, password } };
}

export async function session(request: APIRequestContext, endpoints: Endpoints) {
  const { gateway } = endpoints;
  const suffix = randomUUID();
  const { token, auth, user, account } = await platformUser(request, endpoints);
  const org = (
    await graphql(
      request,
      gateway,
      OrganizationCreateDocument,
      {
        input: { name: `migration-${suffix}`, displayName: "Migration" },
      },
      auth,
    )
  ).organizationCreate;
  expect(org.userErrors).toEqual([]);
  const organizationId = org.organization!.id;
  const headers = { ...auth, "x-organization-id": organizationId };
  const project = (
    await graphql(
      request,
      gateway,
      ProjectCreateDocument,
      {
        input: {
          organizationId,
          name: `migration-${suffix}`,
          displayName: "Migration",
        },
      },
      headers,
    )
  ).projectCreate;
  expect(project.userErrors).toEqual([]);
  return {
    suffix,
    token,
    organizationId,
    user,
    account,
    project: project.project!,
    headers: { ...headers, "x-project-name": project.project!.name },
  };
}
