import { print } from "graphql";
import { randomUUID } from "node:crypto";
import { test, expect } from "../../../fixtures/api.js";
import { graphql } from "../../../fixtures/graphql.js";
import {
  SignUpDocument,
  OrganizationCreateDocument,
  ProjectCreateDocument,
  ProjectsDocument,
  TimelineDocument,
  LocaleCode,
} from "../../../codegen/graphql.js";

test("SC-p7l4 repeated creation returns the same single project", async ({
  request,
  endpoints,
}) => {
  const suffix = randomUUID();
  const signedUp = (
    await graphql(request, endpoints.gateway, SignUpDocument, {
      input: { email: `migration-${suffix}@example.com`, password: `Migration!${suffix}` },
    })
  ).authMutation.signUp;
  expect(signedUp.userErrors).toEqual([]);
  expect(signedUp.token?.accessToken).toBeTruthy();
  const auth = { authorization: `Bearer ${signedUp.token!.accessToken}` };
  const createdOrganization = (
    await graphql(
      request,
      endpoints.gateway,
      OrganizationCreateDocument,
      {
        input: { name: `migration-${suffix}`, displayName: "Migration" },
      },
      auth,
    )
  ).organizationMutation.organizationCreate;
  expect(createdOrganization.userErrors).toEqual([]);
  const organizationId = createdOrganization.organization!.id;
  const headers = {
    ...auth,
    "x-organization-id": organizationId,
    "x-idempotency-key": randomUUID(),
  };
  const input = {
    organizationId,
    name: `migration-${suffix}`,
    displayName: "Migration project",
    locales: [LocaleCode.En],
  };
  const created = (
    await graphql(request, endpoints.gateway, ProjectCreateDocument, { input }, headers)
  ).projectMutation.projectCreate;
  expect(created.userErrors).toEqual([]);
  expect(created.project).toMatchObject({ name: input.name, displayName: input.displayName });
  const repeated = (
    await graphql(request, endpoints.gateway, ProjectCreateDocument, { input }, headers)
  ).projectMutation.projectCreate;
  expect(repeated.userErrors).toEqual([]);
  expect(repeated.project).toEqual(created.project);
  const listed = await graphql(
    request,
    endpoints.gateway,
    ProjectsDocument,
    { organizationId },
    headers,
  );
  expect(listed.projectQuery.projects.totalCount).toBe(1);
  expect(listed.projectQuery.projects.edges.map(({ node }) => node)).toEqual([created.project]);
  await expect
    .poll(
      async () => {
        const timeline = await graphql(
          request,
          endpoints.gateway,
          TimelineDocument,
          { targetId: created.project!.id },
          { ...headers, "x-project-name": input.name },
        );
        return timeline.auditQuery.timeline;
      },
      { timeout: 15000, intervals: [100, 250, 500, 1000] },
    )
    .toMatchObject({
      totalCount: 1,
      edges: [
        {
          node: {
            action: "CREATE",
            source: { service: "project" },
            aggregate: { id: created.project!.id },
          },
        },
      ],
    });
});

// Characterization of an existing defect; this is NOT proof of draft scenario SC-r2d8.
// Fixing INVALID_ID must deliberately change this baseline together with the runtime code.
test("current contract: corrupted organization ID produces a transport error", async ({
  request,
  endpoints,
}) => {
  const suffix = randomUUID();
  const signedUp = (
    await graphql(request, endpoints.gateway, SignUpDocument, {
      input: { email: `migration-${suffix}@example.com`, password: `Migration!${suffix}` },
    })
  ).authMutation.signUp;
  expect(signedUp.userErrors).toEqual([]);
  const response = await request.post(`${endpoints.gateway}/graphql`, {
    headers: { authorization: `Bearer ${signedUp.token!.accessToken}` },
    data: {
      query: print(ProjectCreateDocument),
      variables: {
        input: {
          organizationId: "invalid-global-id",
          name: `migration-${suffix}`,
          displayName: "Invalid",
          locales: [LocaleCode.En],
        },
      },
    },
  });
  expect(response.status()).toBe(200);
  const body = await response.json();
  expect(body.data).toBeNull();
  expect(body.errors).toEqual([
    expect.objectContaining({
      path: ["projectMutation"],
      extensions: expect.objectContaining({
        code: "INTERNAL_SERVER_ERROR",
      }),
    }),
  ]);
});
