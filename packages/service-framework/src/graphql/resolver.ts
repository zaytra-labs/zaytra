import {
  BaseType,
  bindResolverRegistry,
  createAuthorizationMiddleware,
  createExecutor,
  createResolverRegistry,
  type Authorizable,
  type ResolverDefinitions,
} from "@zaytra/graphql-resolver";
import { authorizeAdminContext } from "@zaytra/request-context";
import {
  throwIfBrokerAuthorizeDenied,
  type AuthProvider,
  type AuthorizeParams,
  type BrokerAuthorizeResult,
  type ProtectedResourceAuthorizeParams,
} from "@zaytra/service-runtime";
import type { UseCaseClass } from "../bases.js";
import type { ServiceContext } from "../context.js";
import type { ServiceRuntime } from "../runtime.js";

const RUNTIME = Symbol.for("zaytra.service-context.runtime");
const REGISTRY = Symbol.for("zaytra.service-context.resolver-registry");

/**
 * Binds the request context to the service runtime and its resolver registry.
 *
 * The bindings are enumerable symbol properties: Apollo Server clones the context of every operation
 * with `Object.assign`, which copies enumerable symbols and drops non-enumerable ones. Symbols stay
 * out of `Object.keys` and `JSON.stringify`.
 */
export function bindGraphqlContext(
  context: ServiceContext,
  runtime: ServiceRuntime,
  registry: ((ctx: ServiceContext) => object) | undefined,
): void {
  Object.defineProperty(context, RUNTIME, { value: runtime, enumerable: true });
  if (registry) {
    Object.defineProperty(context, REGISTRY, { value: registry, enumerable: true });
  }
}

export function runtimeOfContext(context: ServiceContext): ServiceRuntime {
  const runtime = (context as unknown as Record<symbol, ServiceRuntime | undefined>)[RUNTIME];
  if (!runtime) {
    throw new Error("GraphQL context is not bound to a service runtime");
  }
  return runtime;
}

/** The service's resolver registry for `createResolverRegistry`. */
export function createServiceResolverRegistry(
  definitions: ResolverDefinitions<ServiceContext>,
): (ctx: ServiceContext) => object {
  return createResolverRegistry<ServiceContext>()(definitions);
}

/**
 * Resolver authorization by gateway claims: permissions are already computed by IAM, no call to IAM is needed.
 * By default the domain is the request's selected project or `org`.
 */
export class AdminContextAuthProvider implements AuthProvider {
  constructor(private readonly context: () => ServiceContext) {}

  get subject(): string | null {
    return this.context().user?.id ?? null;
  }

  async authorize(params: AuthorizeParams): Promise<boolean> {
    const subject = params.subject ?? this.subject;
    if (!subject) {
      return false;
    }
    const context = this.context();
    return authorizeAdminContext(context.adminContext, {
      subject,
      organizationId: params.organizationId,
      organizationName: params.organizationName,
      resource: params.resource,
      action: params.action,
      domain:
        params.domain ?? (context.scope.projectId ? `project:${context.scope.projectId}` : "org"),
    });
  }

  async authorizeProtectedResource(params: ProtectedResourceAuthorizeParams): Promise<boolean> {
    const result = (await runtimeOfContext(this.context()).broker.call(
      "iam.authorizeProtectedResource",
      params,
    )) as BrokerAuthorizeResult;
    throwIfBrokerAuthorizeDenied(result);
    return result.allowed;
  }
}

/**
 * Resolver of the service's admin GraphQL: the request context, the resolver registry, `@TypePolicy` and
 * `@Policy` by gateway claims.
 */
export abstract class ServiceResolver<TProps = unknown, TData = unknown>
  extends BaseType<TProps, TData, ServiceContext, Record<string, any>>
  implements Authorizable
{
  static executor = createExecutor<ServiceContext>({
    middleware: [createAuthorizationMiddleware()],
  });

  readonly authProvider: AuthProvider = new AdminContextAuthProvider(() => this.$ctx);

  protected get services(): Record<string, any> {
    return runtimeOfContext(this.$ctx).services;
  }

  protected get repos(): Record<string, any> {
    return runtimeOfContext(this.$ctx).repos;
  }

  protected get broker() {
    return runtimeOfContext(this.$ctx).broker;
  }

  protected useCase<TInput, TResult>(
    UseCaseClass: UseCaseClass<TInput, TResult>,
    input: TInput,
  ): Promise<TResult> {
    return runtimeOfContext(this.$ctx).runUseCase(UseCaseClass, input);
  }
}

bindResolverRegistry<ServiceContext>(ServiceResolver, (ctx) => {
  const registry = (
    ctx as unknown as Record<symbol, ((ctx: ServiceContext) => object) | undefined>
  )[REGISTRY];
  if (!registry) {
    throw new Error("Service resolver registry is not configured");
  }
  return registry(ctx);
});
