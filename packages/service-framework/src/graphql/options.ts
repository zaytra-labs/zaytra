import type { ApolloServerOptions } from "@apollo/server";
import type { ResolverDefinitions } from "@zaytra/graphql-resolver";
import type { ServiceContext } from "../context.js";
import type { ServiceRuntime } from "../runtime.js";

/**
 * Differences of the service's admin GraphQL from the defaults. By default: introspection is enabled,
 * a selected project and a verified admin context are required, `requestId` equals `request.id`.
 */
export interface AdminGraphqlOptions {
  /** Name of the HTTP listener from options.http; GraphQL does not open a separate port. */
  readonly mount?: string;
  /** External SDL: paths relative to src/service.ts, shared by codegen and the build. */
  readonly externalSdl?: readonly string[];
  readonly requireProject?: boolean;
  readonly requireAuth?: boolean;
  /** Source of `requestId`: the `x-idempotency-key` header with a fallback to `request.id`. */
  readonly requestId?: "request" | "x-idempotency-key";
  readonly introspection?: boolean | "development";
  /** Service name in the admin context middleware logs; defaults to the service name in uppercase. */
  readonly serviceName?: string;
  readonly formatError?: ApolloServerOptions<ServiceContext>["formatError"];
  /** `/healthz` response: `false` means 503 while the service is not ready. */
  readonly health?: (runtime: ServiceRuntime) => boolean | Promise<boolean>;
  /** Dev logger message prefix; defaults to `[<Service>]`. */
  readonly logPrefix?: string;
}

/** Admin subgraph resolvers found in the service's resolvers directory. */
export interface AdminGraphqlResolvers {
  /** Apollo resolver map: `Query`, `Mutation`, scalars, `__resolveReference`. */
  readonly resolvers: Record<string, unknown>;
  /** Resolver classes available as `this.resolvers.<name>` and `ctx.resolvers`. */
  readonly registry?: ResolverDefinitions<ServiceContext>;
}
