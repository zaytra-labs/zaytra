import { maskGatewayError } from "./mask-error.js";
import { initializeGatewayRbac } from "./gateway-rbac.js";
import { E2E_TEST_HEADER } from "@zaytra/observability";
import { defineConfig } from "@graphql-hive/gateway";
import { ADMIN_CONTEXT_HEADER, REQUEST_TIMESTAMP_HEADER } from "@zaytra/request-context";
import { GraphQLError } from "graphql";
import { createAdminContextPlugin } from "./plugins/admin-context/index.js";
import { createHttpSubscriptionGatewayConfig } from "./http-subscriptions.js";
import { jsonScalar } from "./scalars.js";
import { createGatewayObservability } from "./gateway-observability.js";

const observability = createGatewayObservability({
  surface: "admin",
});
await initializeGatewayRbac();
const adminContext = createAdminContextPlugin({ logger: observability.logger });
await observability.init();
const subscriptions = createHttpSubscriptionGatewayConfig(
  process.env.HIVE_ADMIN_CALLBACK_URL ?? "http://localhost:4001/callback",
);
const unsupportedNodeQuery = () => {
  throw new GraphQLError("node query is not supported in current schema version");
};
const unsupportedNodesQuery = () => {
  throw new GraphQLError("nodes query is not supported in current schema version");
};

export function createGatewayConfig(
  plugins: readonly import("@graphql-hive/gateway-runtime").GatewayPlugin[] = [],
) {
  return defineConfig({
    ...subscriptions,
    ...(observability.logger ? { logging: observability.logger } : {}),
    disableWebsockets: false,
    multipart: true,
    maskedErrors: { maskError: maskGatewayError },
    requestId: adminContext.requestId,
    additionalTypeDefs: /* GraphQL */ `
      extend type Query {
        node(id: ID!): Node
        nodes(ids: [ID!]!): [Node]!
      }
    `,
    additionalResolvers: {
      JSON: jsonScalar,
      Query: {
        node: unsupportedNodeQuery,
        nodes: unsupportedNodesQuery,
      },
    },
    plugins: () => [adminContext.plugin, observability.plugin, ...plugins],
    propagateHeaders: {
      fromClientToSubgraphs({ request }) {
        return {
          authorization: request.headers.get("authorization"),
          [ADMIN_CONTEXT_HEADER]: adminContext.contextFor(request),
          [REQUEST_TIMESTAMP_HEADER]: adminContext.requestTimestampFor(request),
          "x-project-name": request.headers.get("x-project-name"),
          "user-agent": request.headers.get("user-agent"),
          "x-request-id":
            observability.contextFor(request)?.request_id ?? request.headers.get("x-request-id"),
          "apollo-require-preflight": request.headers.get("apollo-require-preflight"),
          traceparent:
            observability.contextFor(request)?.traceparent ?? request.headers.get("traceparent"),
          tracestate: request.headers.get("tracestate"),
          [E2E_TEST_HEADER]: request.headers.get(E2E_TEST_HEADER),
        };
      },
    },
  });
}

export const gatewayConfig = createGatewayConfig();
