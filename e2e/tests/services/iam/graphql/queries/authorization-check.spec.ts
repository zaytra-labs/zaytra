import {
  decodeGlobalIdByType,
  encodeGlobalIdByType,
  GlobalIdEntity,
} from "@zaytra/graphql-global-id";
import { CheckAccessDocument } from "../../../../../codegen/graphql.js";
import { graphql, graphqlResponse } from "../../../../../fixtures/graphql.js";
import { memberSession, membership } from "../../../../../fixtures/membership.js";
import { session } from "../../../../../fixtures/session.js";
import { expect, zaytraTest } from "../../../../../fixtures/testing.js";

zaytraTest(
  {
    sc: "SC-2vez",
    surface: "Query.authorizationCheck",
    aspect: "validation",
    title: "rejects a malformed or wrong-type organization at the aliased field",
  },
  async ({ request, endpoints }) => {
    const owner = await session(request, endpoints);
    for (const organizationId of ["invalid", owner.project.id]) {
      const response = (
        await graphqlResponse(
          request,
          endpoints.gateway,
          CheckAccessDocument,
          {
            input: { organizationId, domain: "org", resource: "org.profile", action: "read" },
          },
          owner.headers,
        )
      ).response;
      expect(response.status()).toBe(200);
      const body = await response.json();
      expect(body.errors).toMatchObject([{ path: ["check"], extensions: { code: "INVALID_ID" } }]);
      expect(body.data?.check).toBeFalsy();
    }
  },
);

zaytraTest(
  {
    sc: "SC-v601",
    surface: "Query.authorizationCheck",
    aspect: "auth-forbidden",
    title: "a new request after revocation loses previously authorized project access",
  },
  async ({ request, endpoints }) => {
    const { id, project, invite, revoke } = await membership(request, endpoints);
    const other = await memberSession(request, endpoints);
    const { domain } = await project();
    const check = async (scope: string) =>
      (
        await graphql(
          request,
          endpoints.gateway,
          CheckAccessDocument,
          {
            input: {
              organizationId: id,
              domain: scope,
              resource: "project.profile",
              action: "read",
            },
          },
          { authorization: other.headers.authorization },
        )
      ).check;
    await invite(other.user.email, domain, "viewer");
    for (const scope of [domain, "project:" + domain.slice(8).toUpperCase()]) {
      expect(await check(scope)).toEqual({ allowed: true, deniedReason: null });
    }
    await revoke(other.user.id, domain);
    const denied = await check(domain);
    expect(denied.allowed).toBe(false);
    expect(denied.deniedReason).toBeTruthy();
    expect(await check(domain)).toEqual(denied);
  },
);

zaytraTest(
  {
    sc: ["SC-rb16", "SC-au81", "SC-v601"],
    surface: "Query.authorizationCheck",
    aspects: ["happy-path", "auth-forbidden"],
    title: "checks live grants and positional decisions through Admin and the broker",
  },
  async ({ request, endpoints }) => {
    const owner = await session(request, endpoints);
    const actor = await memberSession(request, endpoints);
    const org = decodeGlobalIdByType(owner.organizationId, GlobalIdEntity.Organization);
    const userId = decodeGlobalIdByType(actor.user.id, GlobalIdEntity.User);
    const projectId = decodeGlobalIdByType(owner.project.id, GlobalIdEntity.Project);
    const domain = `project:${projectId}`;
    const tuple = { domain, resource: "project.profile", action: "write" };
    const selected = { ...owner.headers, authorization: actor.headers.authorization };
    const transport = async (
      headers: Record<string, string>,
      query: string,
      variables: unknown,
    ) => {
      const response = (
        await graphqlResponse(request, endpoints.gateway, query, variables, headers)
      ).response;
      expect(response.status()).toBe(200);
      return response.json();
    };
    const submit = async (members: unknown[]) => {
      const response = await transport(
        owner.headers,
        `
  mutation Roles($org: ID!, $input: OrganizationUpdateInput!) {
    organizationUpdate(organizationId: $org, operations: $input) {
      operationResults {
        applied
        entityId
        errors {
          code
          field
        }
      }
      userErrors {
        code
        field
      }
    }
  }
`,
        { org: owner.organizationId, input: { members } },
      );
      expect(response.errors).toBeUndefined();
      const update = response.data.organizationUpdate;
      expect(update.userErrors).toEqual([]);
      return update.operationResults;
    };
    const check = (id: string, d: string, headers = selected) =>
      transport(
        headers,
        `
  query Access($id: ID!, $domain: String!) {
    decision: authorizationCheck(
      input: {organizationId: $id, domain: $domain, resource: "project.profile", action: "write"}
    ) {
      allowed
      deniedReason
    }
  }
`,
        { id, domain: d },
      );
    const broker = async (action: string, params: unknown) => {
      const response = await request.post(`${endpoints.proxy}/__test/actions/call`, {
        data: { action, params, callerService: "apps" },
      });
      expect(response.status()).toBe(200);
      return (await response.json()).result;
    };

    const operations = await submit([
      {
        action: "INVITE",
        invite: {
          email: actor.user.email!.toUpperCase(),
          roles: [{ domain: "org", role: "admin" }],
        },
      },
      { action: "GRANT_ACCESS", grantAccess: { userId: actor.user.id, domain, role: "viewer" } },
    ]);
    expect(operations.map((value: { applied: boolean }) => value.applied)).toEqual([true, true]);
    const upper = `project:${projectId.toUpperCase()}`;
    for (const d of [domain, upper]) {
      expect((await check(owner.organizationId, d)).data.decision).toEqual({
        allowed: true,
        deniedReason: null,
      });
    }
    expect((await check(owner.organizationId, domain.toUpperCase())).data.decision).toMatchObject({
      allowed: false,
    });
    for (const id of [
      owner.project.id,
      encodeGlobalIdByType("bad-uuid", GlobalIdEntity.Organization),
    ]) {
      expect((await check(id, domain)).errors).toMatchObject([
        {
          path: ["decision"],
          extensions: { code: "INVALID_ID" },
        },
      ]);
    }
    const who = { ...tuple, subject: userId };
    expect(
      await broker("iam.authorize", { ...who, organizationName: owner.project.name }),
    ).toMatchObject({ allowed: true });
    expect(
      await broker("iam.authorize", {
        ...who,
        organizationId: org,
        organizationName: actor.project.name,
      }),
    ).toMatchObject({ allowed: false });
    const entry = { ...tuple, userId };
    const batch = () =>
      broker("iam.batchAuthorize", {
        organizationId: org,
        requests: [
          entry,
          { ...entry, domain: upper },
          { ...entry, domain: domain.toUpperCase() },
          { ...entry, resource: "org.profile" },
          { ...entry, action: "admin", resource: "project.data" },
          entry,
        ],
      });
    expect(await batch()).toEqual({ results: [true, true, false, false, false, true] });
    await submit([
      { action: "REMOVE_ACCESS", removeAccess: { userId: actor.user.id, domain: "org" } },
    ]);
    expect((await check(owner.organizationId, domain)).data.decision).toEqual({
      allowed: false,
      deniedReason: expect.any(String),
    });
    expect(await batch()).toEqual({ results: [false, false, false, false, false, false] });
  },
);

zaytraTest(
  {
    sc: ["SC-c1b4", "SC-p4y5", "SC-d6nz"],
    surface: "Query.authorizationCheck",
    aspect: "auth-forbidden",
    title: "expose safe authorization reasons through the gateway",
  },
  async ({ request, endpoints }) => {
    const owner = await session(request, endpoints);
    const check = async (headers: Record<string, string>, resource: string) => {
      const response = (
        await graphqlResponse(
          request,
          endpoints.gateway,
          `
  query Access($id: ID!, $resource: String!) {
    authorizationCheck(
      input: {organizationId: $id, domain: "org", resource: $resource, action: "read"}
    ) {
      allowed
      deniedReason
    }
  }
`,
          { id: owner.organizationId, resource },
          headers,
        )
      ).response;
      const body = await response.json();
      expect(body.errors).toBeUndefined();
      return body.data.authorizationCheck;
    };
    expect(await check({}, "org.profile")).toEqual({
      allowed: false,
      deniedReason: expect.any(String),
    });
    expect(await check(owner.headers, "org.profile")).toEqual({
      allowed: true,
      deniedReason: null,
    });
    expect(await check(owner.headers, "org.unknown")).toEqual({
      allowed: false,
      deniedReason: expect.any(String),
    });
  },
);
