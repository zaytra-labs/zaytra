import { it, expect } from "@jest/globals";
import { fileURLToPath } from "node:url";
import { loadSubgraphTypeDefs } from "@zaytra/graphql-admin-foundation";
import { startOpsGraphqlServer } from "./server.js";
import type { ServiceRuntime } from "../runtime.js";
import { ContextStore } from "../context.js";
import { OPERATOR_CONTEXT_HEADER } from "@zaytra/request-context";

it("SC-oc71 a service verifies each request and checks the live root capability", async () => {
  const contexts = new ContextStore("example");
  let active = true;
  const grant = "example.directory:read";
  const denied = () => {
    throw new Error("No execution expected");
  };
  const dir = fileURLToPath(
    new URL("../../../../services/iam/src/api/graphql-ops/schema/", import.meta.url),
  );
  // Every root of the schema needs a resolver and a capability, or the server does not start.
  const fields = (root: string) =>
    loadSubgraphTypeDefs(dir).flatMap((document) =>
      document.definitions.flatMap((node) =>
        node.kind === "ObjectTypeDefinition" && node.name.value === root
          ? (node.fields ?? []).map((field) => field.name.value)
          : [],
      ),
    );
  const resolvers = (root: string) =>
    Object.fromEntries(fields(root).map((name) => [name, denied]));
  const roots = ["Query", "Mutation"].flatMap((root) =>
    fields(root).map((name) => `${root}.${name}`),
  );
  const runtime = {
    name: "example",
    contexts,
    createContext: (kind: string, fields: object) => ({ kind, ...fields }),
    definition: {
      options: {
        graphql: { ops: { capabilities: Object.fromEntries(roots.map((key) => [key, grant])) } },
      },
      graphql: {
        ops: {
          resolvers: {
            Query: {
              ...resolvers("Query"),
              currentOperator: () => {
                const ctx = contexts.require();
                expect(ctx.project).toBeUndefined();
                expect(ctx.adminContext).toBeUndefined();
                return { role: ctx.operatorContext!.role };
              },
            },
            Mutation: resolvers("Mutation"),
          },
        },
      },
    },
    broker: {
      call: async (action: string, proof: { token: string; requestHash: string }) => {
        expect(action).toBe("iam.resolveOperatorContext");
        if (!active) {
          return null;
        }
        return {
          service: "example",
          aud: "urn:zaytra:ops",
          kind: "operator",
          mode: "OPERATOR",
          instanceId: "deployment",
          role: "Agent",
          roleEpoch: 2,
          subject: "actor",
          sessionId: "session",
          grant: { id: "grant", scopes: ["openid"], expiresAt: Date.now() + 60000 },
          requestHash: proof.requestHash,
          capabilities: [proof.token === "limited" ? "another:read" : grant],
          expiresAt: Date.now() + 10000,
        };
      },
    },
  } as unknown as ServiceRuntime;
  const server = await startOpsGraphqlServer(runtime, 0, dir);
  try {
    const call = (token: string) =>
      server.app.inject({
        method: "POST",
        url: "/internal/ops/graphql",
        headers: { [OPERATOR_CONTEXT_HEADER]: token },
        payload: { query: "query Read {currentOperator {role}}", operationName: "Read" },
      });
    expect((await call("active")).json().data.currentOperator.role).toBe("Agent");
    expect((await call("limited")).statusCode).toBe(403);
    active = false;
    expect((await call("active")).statusCode).toBe(403);
  } finally {
    await server.close();
  }
});
