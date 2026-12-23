import { AsyncLocalStorage } from "node:async_hooks";
import { CacheSession } from "@zaytra/cache";
import type { OperatorContext, AdminContextClaims, ContextProject } from "@zaytra/request-context";
import type {
  BrokerCallContext,
  BrokerWorkflowStartOptions,
  IdempotencyContext,
  ServiceBroker,
  WorkflowExecutionContext,
} from "@zaytra/service-runtime";
import type { FastifyRequest } from "fastify";

/** Admitted resource identifiers for the current request, action, event or workflow. */
export interface ContextScope {
  readonly instanceId?: string;
  readonly organizationId?: string;
  readonly projectId?: string;
}

export type ContextKind = "graphql" | "action" | "event" | "workflow" | "lifecycle" | "schedule";

export interface WorkflowCallOptions extends BrokerWorkflowStartOptions {
  readonly idempotency: IdempotencyContext;
}

export interface WorkflowLauncher {
  (input: unknown, options: WorkflowCallOptions): Promise<any>;
  start(input: unknown, options: WorkflowCallOptions): Promise<{ workflowId: string }>;
}

export interface BaseServiceContext {
  readonly limits: import("@zaytra/service-config").LimitsService;
  readonly service: string;
  readonly kind: ContextKind;
  readonly requestId: string;
  readonly requestTimestamp: number;
  readonly scope: ContextScope;
  readonly user?: { readonly id: string };
  /** Verified gateway claims; present only in admin GraphQL. */
  readonly adminContext?: AdminContextClaims;
  readonly operatorContext?: OperatorContext;
  /** The selected project from the gateway claims; present only in admin GraphQL. */
  readonly project?: ContextProject;
  /** Broker call context in an action and an event handler. */
  readonly call?: BrokerCallContext;
  /** Durable workflow context. */
  readonly execution?: WorkflowExecutionContext;
  readonly loaders: Record<string, any>;
  /** Starting a service workflow: `ctx.workflows.<name>(input, { idempotency })`. */
  readonly workflows: Record<string, WorkflowLauncher>;
}

/** Service context: base fields and fields from its `context.*` hooks. */
export type ServiceContext = BaseServiceContext & Record<string, any>;

export interface WorkflowContextSource {
  readonly input: unknown;
  readonly execution: WorkflowExecutionContext;
  readonly instance: object;
}

/**
 * Hooks add their fields to the base context in each of the three places where it is built. The hook
 * result is merged with the base context.
 */
export interface ContextHooks {
  readonly graphql?: (
    base: BaseServiceContext,
    request: FastifyRequest,
  ) => Record<string, unknown> | Promise<Record<string, unknown>>;
  readonly action?: (
    base: BaseServiceContext,
    call: BrokerCallContext,
  ) => Record<string, unknown> | Promise<Record<string, unknown>>;
  readonly workflow?: (
    base: BaseServiceContext,
    source: WorkflowContextSource,
  ) => Record<string, unknown> | Promise<Record<string, unknown>>;
}

/** ALS storage of a single service's context. It is visible to use cases, repos, services and workflows. */
export class ContextStore {
  private readonly storage = new AsyncLocalStorage<ServiceContext>();

  constructor(private readonly service: string) {}

  current(): ServiceContext | undefined {
    return this.storage.getStore();
  }

  require(): ServiceContext {
    const context = this.storage.getStore();
    if (!context) {
      throw new Error(`Service "${this.service}" context is not available`);
    }
    return context;
  }

  /** HTTP request context: held until the end of request processing, like `CacheSession`. */
  enter(context: ServiceContext): void {
    CacheSession.enter(
      new CacheSession({
        instanceId: context.scope.instanceId,
        organizationId: context.scope.organizationId,
        projectId: context.scope.projectId,
        user: context.user?.id ?? context.operatorContext?.subject,
        locale: typeof context.locale === "string" ? context.locale : undefined,
      }),
    );
    this.storage.enterWith(context);
  }

  run<T>(context: ServiceContext, work: () => Promise<T>): Promise<T> {
    const scope = {
      instanceId: context.scope.instanceId,
      organizationId: context.scope.organizationId,
      projectId: context.scope.projectId,
      user: context.user?.id ?? context.operatorContext?.subject,
      locale: typeof context.locale === "string" ? context.locale : undefined,
    };
    const current = CacheSession.current();
    const session =
      current &&
      Object.entries(scope).every(
        ([key, value]) => current.context[key as keyof typeof scope] === value,
      )
        ? current
        : new CacheSession(scope);
    return this.storage.run(context, () =>
      CacheSession.run(work, session).finally(() => {
        if (session !== current) {
          session.finish();
        }
      }),
    );
  }
}

/** Starting a service workflow by short name with the request's admin context by default. */
export function createWorkflowLaunchers(
  broker: ServiceBroker,
  service: string,
  context: () => BaseServiceContext,
): Record<string, WorkflowLauncher> {
  const qualify = (name: string) => (name.includes(".") ? name : `${service}.${name}`);
  const options = ({ idempotency: _idempotency, ...rest }: WorkflowCallOptions) => {
    const { adminContext, execution } = context();
    if (execution) {
      if (rest.adminContext || (rest.workflowContext && rest.workflowContext !== execution)) {
        throw new Error("A child workflow cannot override the admitted execution context");
      }
      return { ...rest, workflowContext: execution };
    }
    return rest.workflowContext || rest.adminContext || !adminContext
      ? rest
      : { ...rest, adminContext };
  };
  return new Proxy({} as Record<string, WorkflowLauncher>, {
    get(_target, name) {
      // `then` would make the object thenable: `await ctx.workflows` would start the `<service>.then` workflow.
      if (typeof name !== "string" || name === "then") {
        return undefined;
      }
      const launcher = ((input: unknown, call: WorkflowCallOptions) =>
        broker.runWorkflow(
          qualify(name),
          input,
          call.idempotency,
          options(call),
        )) as WorkflowLauncher;
      launcher.start = (input, call) =>
        broker.startWorkflow(qualify(name), input, call.idempotency, options(call));
      return launcher;
    },
  });
}
