import type { AddressInfo } from "node:net";
import { afterEach, expect, it, jest } from "@jest/globals";
import fastify, { type FastifyInstance } from "fastify";
import { buildSchema } from "graphql";
import { BrokerTransportError } from "@zaytra/service-runtime";
import { OPERATOR_CONTEXT_HEADER } from "@zaytra/request-context";
import { OperationsDenied, registerEndpoint } from "./endpoint.js";
import { inspectionQueries } from "./graphql-ops/inspection.js";
import { asTerms } from "./graphql-ops/resolvers.js";

let app: FastifyInstance;
afterEach(async () => {
  await app?.close();
});
function endpoint() {
  app = fastify();
  const schema = buildSchema(`type Query {
    unavailable: String
    denied: String
    auditedPayload(id: ID!, reason: String!): String
  }`);
  const fields = schema.getQueryType()!.getFields();
  fields.unavailable!.resolve = () => {
    throw Error("Internal query detail");
  };
  fields.denied!.resolve = () => {
    throw new OperationsDenied("profiles:write");
  };
  const disclose = jest.fn(async () => null);
  fields.auditedPayload!.resolve = inspectionQueries({ broker: { call: disclose } } as never)
    .auditedPayload as never;
  const audit = jest.fn(async (input: { actionId: string }) => ({ actionId: input.actionId }));
  const verify = jest.fn(async (proof: { requestHash: string }) => ({
    ...proof,
    aud: "urn:zaytra:ops",
    service: "operations",
    kind: "operator",
    mode: "OPERATOR",
    subject: "user",
    sessionId: "session",
    grant: { id: "grant", scopes: ["openid"], expiresAt: Date.now() + 60000 },
    role: "Support",
    capabilities: ["profiles:read", "workflows:disclose"],
    roleEpoch: 2,
    instanceId: "test",
    expiresAt: Date.now() + 10000,
  }));
  const call = async (name: string, input: { requestHash: string; actionId: string }) => {
    if (name === "iam.resolveOperatorContext") {
      return verify(input);
    }
    expect(name).toBe("audit.recordPlatformAction");
    return audit(input);
  };
  registerEndpoint(app, schema, { call } as never, true);
  // Jest cannot load the ESM dependency of `app.inject`, so requests use a real listener.
  const post = async (payload: Record<string, string>, proof = true) => {
    const origin = app.server.listening
      ? `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`
      : await app.listen({ port: 0, host: "127.0.0.1" });
    const response = await fetch(`${origin}/internal/ops/graphql`, {
      method: "POST",
      body: JSON.stringify(payload),
      headers: {
        "content-type": "application/json",
        ...(proof ? { [OPERATOR_CONTEXT_HEADER]: "proof" } : {}),
      },
    });
    const text = await response.text();
    return {
      statusCode: response.status,
      headers: response.headers,
      json: () => JSON.parse(text) as unknown,
    };
  };
  return { post, verify, audit, disclose };
}
it("SC-op70 an old sign-in cannot disclose a workflow payload", async () => {
  const { post, audit, disclose } = endpoint();
  const response = await post({ query: '{ auditedPayload(id: "run", reason: "Incident 5") }' });
  expect(response.statusCode).toBe(403);
  expect(response.json()).toEqual({
    data: null,
    errors: [
      {
        message: "REAUTHENTICATION_REQUIRED",
        extensions: { code: "REAUTHENTICATION_REQUIRED" },
      },
    ],
  });
  expect(disclose).not.toHaveBeenCalled();
  expect(audit).not.toHaveBeenCalled();
});
it("separates invalid input, missing context, IAM outage and execution errors", async () => {
  const { post, verify } = endpoint();
  expect((await post({})).statusCode).toBe(400);
  expect((await post({ query: "{denied}" }, false)).statusCode).toBe(403);
  expect(verify).not.toHaveBeenCalled();
  verify.mockRejectedValueOnce(Error("offline"));
  expect((await post({ query: "{denied}" })).statusCode).toBe(503);
  const response = await post({ query: "{unavailable}" });
  expect(response.json()).toEqual({ errors: [{ message: "Operation rejected" }] });
  expect(response.headers.get("cache-control")).toBe("no-store");
});
it("SC-pa6d retries the same denial receipt and reports an unavailable audit log", async () => {
  const { post, audit } = endpoint();
  audit.mockRejectedValueOnce(new BrokerTransportError("reply lost"));
  expect((await post({ query: "{denied}" })).statusCode).toBe(403);
  expect(audit).toHaveBeenCalledTimes(2);
  expect(audit.mock.calls[0]).toEqual(audit.mock.calls[1]);
  expect(audit.mock.calls[0]![0]).toMatchObject({
    action: "operations.accessDenied",
    target: "profiles:write",
    result: "DENIED",
    roleEpoch: 2,
  });
  audit.mockResolvedValueOnce({ actionId: "other" });
  expect((await post({ query: "{denied}" })).statusCode).toBe(503);
});
it("retains explicit zero and rejects duplicate terms before submitting a command", () => {
  const term = {
    kind: "GAUGE",
    key: "catalog.items",
    mode: "HARD",
    unit: "count",
    value: 0,
  } as const;
  expect(asTerms([term])[term.key]).toEqual({
    kind: "GAUGE",
    mode: "HARD",
    unit: "count",
    value: 0,
  });
  expect(() => asTerms([term, term])).toThrow("Duplicate limit");
});
