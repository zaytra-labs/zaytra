import { randomBytes } from "node:crypto";
import { parse, print } from "graphql";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { OpsAuthConfig } from "@zaytra/service-config/admin-shell";
import type { OpsRoutes } from "@zaytra/service-config/admin-shell";
import { handleOpsGraphql, OPS_ORGANIZATION_HEADER } from "./gateway";

const origin = "https://ops.example.test";
const config: OpsAuthConfig = {
  origin,
  issuer: "https://login.example.test/auth/ops",
  internalUrl: "http://iam.internal:10010",
  clientId: "zaytra-ops",
  resource: "urn:zaytra:ops",
  clientSecret: randomBytes(32).toString("base64url"),
  activeKey: "a",
  cookieKeys: new Map([["a", randomBytes(32)]]),
  gatewayToken: randomBytes(32).toString("base64url"),
  routesFile: "/project/.zaytra/build/ops-routes.json",
};
const routes: OpsRoutes = {
  "Query.organizationStates": {
    service: "iam",
    endpoint: "http://iam.internal:10010/internal/ops/graphql",
  },
  "Mutation.revokeOperator": {
    service: "iam",
    endpoint: "http://iam.internal:10010/internal/ops/graphql",
  },
  "Query.operatorBillingAccount": {
    service: "billing",
    endpoint: "http://billing.internal:10102/internal/ops/graphql",
  },
};
const headers = {
  origin,
  "content-type": "application/json",
  "x-zaytra-admin": "1",
  authorization: "Bearer operator.access.token",
};

function request(body: unknown, extra: Record<string, string> = {}) {
  return new Request(origin + "/api/ops/graphql", {
    method: "POST",
    headers: { ...headers, ...extra },
    body: JSON.stringify(body),
  });
}

async function send(body: unknown, extra?: Record<string, string>) {
  const response = await handleOpsGraphql(request(body, extra), config, () => routes);
  return {
    response,
    body: (await response.json()) as { errors?: { extensions: { code: string } }[] },
  };
}

/** What the gateway forwards: the operation as one printed definition. */
const forwarded = (operation: { query: string }) => ({
  ...operation,
  query: print(parse(operation.query)),
});

const code = (body: { errors?: { extensions: { code: string } }[] }) =>
  body.errors?.[0]?.extensions.code;

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("Ops GraphQL on the Admin server", () => {
  it("SC-o9c2 forwards one signed operation and never the operator token", async () => {
    const operation = {
      query: "query Page($limit: Int) { organizationStates(limit: $limit) { nextCursor } }",
      variables: { limit: 5 },
      operationName: "Page",
    };
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(Response.json({ token: "signed.context", body: operation }))
      .mockResolvedValueOnce(Response.json({ data: { organizationStates: { nextCursor: null } } }));
    vi.stubGlobal("fetch", fetch);
    const { response, body } = await send({
      ...operation,
      extensions: { clientLibrary: { name: "apollo" } },
    });
    expect(response.status).toBe(200);
    expect(body).toEqual({ data: { organizationStates: { nextCursor: null } } });
    expect(response.headers.get("cache-control")).toBe("no-store");
    const [contextUrl, contextInit] = fetch.mock.calls[0]!;
    expect(contextUrl).toBe("http://iam.internal:10010/internal/ops/context");
    expect(contextInit.headers).toMatchObject({
      authorization: "Bearer operator.access.token",
      "x-ops-gateway": config.gatewayToken,
    });
    expect(JSON.parse(contextInit.body)).toEqual({ service: "iam", body: forwarded(operation) });
    const [serviceUrl, serviceInit] = fetch.mock.calls[1]!;
    expect(serviceUrl).toBe(routes["Query.organizationStates"]!.endpoint);
    expect(serviceInit.headers).toEqual({
      "content-type": "application/json",
      "x-zaytra-operator-context": "signed.context",
    });
    expect(JSON.parse(serviceInit.body)).toEqual(operation);
  });

  it("SC-op70 reports a stale sign-in without contacting the service", async () => {
    const operation = { query: 'mutation { revokeOperator(userId: "x") }' };
    for (const [answer, expected] of [
      [
        Response.json({ error: "reauthentication_required" }, { status: 403 }),
        "REAUTHENTICATION_REQUIRED",
      ],
      [new Response(null, { status: 403 }), "ACCESS_DENIED"],
    ] as const) {
      const fetch = vi.fn().mockResolvedValueOnce(answer);
      vi.stubGlobal("fetch", fetch);
      const { response, body } = await send(operation);
      expect(response.status).toBe(403);
      expect(code(body)).toBe(expected);
      expect(fetch).toHaveBeenCalledTimes(1);
    }
  });

  it("SC-o9c2 answers a malformed service result as a service fault", async () => {
    for (const result of [[{ data: {} }], { unexpected: true }]) {
      const operation = { query: "{ organizationStates { nextCursor } }" };
      vi.stubGlobal(
        "fetch",
        vi
          .fn()
          .mockResolvedValueOnce(Response.json({ token: "signed", body: operation }))
          .mockResolvedValueOnce(Response.json(result)),
      );
      const { response, body } = await send(operation);
      expect(response.status).toBe(502);
      expect(code(body)).toBe("OPS_SERVICE_UNAVAILABLE");
    }
  });

  it("SC-o9c2 inlines shared fragments so the service receives one definition", async () => {
    const operation = {
      query:
        "query States { organizationStates { ...Page } } fragment Page on TenantStates { nextCursor items { ...Item } } fragment Item on TenantState { handle }",
      operationName: "States",
    };
    const single = {
      operationName: "States",
      query: print(
        parse(
          "query States { organizationStates { ... on TenantStates { nextCursor items { ... on TenantState { handle } } } } }",
        ),
      ),
    };
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(Response.json({ token: "signed", body: single }))
      .mockResolvedValueOnce(Response.json({ data: { organizationStates: { nextCursor: null } } }));
    vi.stubGlobal("fetch", fetch);
    const { response } = await send(operation);
    expect(response.status).toBe(200);
    expect(JSON.parse(fetch.mock.calls[0]![1].body).body).toEqual(single);
    expect(parse(JSON.parse(fetch.mock.calls[1]![1].body).query).definitions).toHaveLength(1);
  });

  it("SC-o9c2 names the tenant of a billing root only through the signed context", async () => {
    const operation = { query: "{ operatorBillingAccount { provider } }" };
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(Response.json({ token: "signed", body: operation }))
      .mockResolvedValueOnce(Response.json({ data: { operatorBillingAccount: null } }));
    vi.stubGlobal("fetch", fetch);
    const { response } = await send(operation, { [OPS_ORGANIZATION_HEADER]: "org-global-id" });
    expect(response.status).toBe(200);
    expect(JSON.parse(fetch.mock.calls[0]![1].body)).toEqual({
      service: "billing",
      body: forwarded(operation),
      target: { organizationId: "org-global-id" },
    });
    expect(fetch.mock.calls[1]![0]).toBe(routes["Query.operatorBillingAccount"]!.endpoint);
  });

  it("SC-o9c3 refuses anything but a single named root before contacting IAM", async () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    for (const query of [
      "{ organizationStates { nextCursor } operatorBillingAccount { provider } }",
      "{ states: organizationStates { nextCursor } }",
      "{ ...Root } fragment Root on Query { organizationStates { nextCursor } }",
      "{ organizationStates { nextCursor } } fragment F on Query { __typename } { currentUser }",
      "query A { organizationStates { nextCursor } } query B { organizationStates { nextCursor } }",
      "{ __schema { types { name } } }",
      "subscription { organizationStates { nextCursor } }",
    ]) {
      const { response, body } = await send({ query });
      expect(response.status).toBe(400);
      expect(code(body)).toBe("SINGLE_ROOT_REQUIRED");
    }
    for (const query of [
      "{ organizationStates { ...A } } fragment A on TenantStates { ...B } fragment B on TenantStates { ...A }",
      "{ organizationStates { ...Missing } }",
    ]) {
      expect(code((await send({ query })).body)).toBe("INVALID_REQUEST");
    }
    const unknown = await send({ query: "{ currentUser { id } }" });
    expect(code(unknown.body)).toBe("OPERATION_NOT_FOUND");
    const broken = await send({ query: "{ organizationStates {" });
    expect(code(broken.body)).toBe("GRAPHQL_PARSE_FAILED");
    expect(fetch).not.toHaveBeenCalled();
  });

  it("SC-o9c3 accepts only same-origin JSON from the console with a bearer token", async () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    const query = { query: "{ organizationStates { nextCursor } }" };
    expect((await send(query, { origin: "https://admin.example.test" })).response.status).toBe(403);
    expect((await send(query, { "x-zaytra-admin": "0" })).response.status).toBe(403);
    expect((await send(query, { "sec-fetch-site": "cross-site" })).response.status).toBe(403);
    expect((await send(query, { "content-type": "text/plain" })).response.status).toBe(415);
    const anonymous = await send(query, { authorization: "" });
    expect(anonymous.response.status).toBe(401);
    expect(code(anonymous.body)).toBe("TOKEN_INVALID");
    const get = await handleOpsGraphql(
      new Request(origin + "/api/ops/graphql"),
      config,
      () => routes,
    );
    expect(get.status).toBe(405);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("SC-o9c3 reports a token that expired before execution so the client can renew it", async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(null, {
          status: 401,
          headers: { "x-zaytra-execution": "expired-before-execution" },
        }),
      )
      .mockResolvedValueOnce(new Response(null, { status: 401 }))
      .mockResolvedValueOnce(new Response(null, { status: 403 }))
      .mockResolvedValueOnce(new Response(null, { status: 503 }));
    vi.stubGlobal("fetch", fetch);
    const query = { query: "{ organizationStates { nextCursor } }" };
    const expired = await send(query);
    expect(expired.response.status).toBe(401);
    expect(expired.response.headers.get("x-zaytra-execution")).toBe("rejected");
    expect(code(expired.body)).toBe("TOKEN_EXPIRED");
    expect(expired.body).toMatchObject({ data: null });
    expect(expired.body.errors).toHaveLength(1);
    expect(code((await send(query)).body)).toBe("SESSION_INVALID");
    const denied = await send(query);
    expect(denied.response.status).toBe(403);
    expect(code(denied.body)).toBe("ACCESS_DENIED");
    expect((await send(query)).response.status).toBe(503);
    expect(fetch).toHaveBeenCalledTimes(4);
  });

  it("passes a refusal of the owning service through with its status", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValueOnce(
          Response.json({
            token: "signed",
            body: { query: "{ organizationStates { nextCursor } }" },
          }),
        )
        .mockResolvedValueOnce(
          Response.json({ errors: [{ message: "Operation rejected" }] }, { status: 403 }),
        ),
    );
    const { response, body } = await send({ query: "{ organizationStates { nextCursor } }" });
    expect(response.status).toBe(403);
    expect(body).toEqual({ errors: [{ message: "Operation rejected" }] });
  });
});
