import { randomUUID } from "node:crypto";
import type { APIRequestContext } from "@playwright/test";
import { expect } from "./api.js";
import { graphql } from "./graphql.js";
import {
  SignUpDocument,
  OrganizationCreateDocument,
  ProjectCreateDocument,
  LocaleCode,
} from "../codegen/graphql.js";

export async function session(request: APIRequestContext, gateway: string) {
  const suffix = randomUUID();
  const signup = (
    await graphql(request, gateway, SignUpDocument, {
      input: { email: `migration-${suffix}@example.com`, password: `Migration!${suffix}` },
    })
  ).authMutation.signUp;
  expect(signup.userErrors).toEqual([]);
  const token = signup.token!.accessToken;
  const auth = { authorization: `Bearer ${token}` };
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
  ).organizationMutation.organizationCreate;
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
          locales: [LocaleCode.En],
        },
      },
      headers,
    )
  ).projectMutation.projectCreate;
  expect(project.userErrors).toEqual([]);
  return {
    suffix,
    token,
    organizationId,
    user: signup.user!,
    project: project.project!,
    headers: { ...headers, "x-project-name": project.project!.name },
  };
}
