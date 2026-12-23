import type { UserError } from "./ZodSchema.js";
import {
  AdminContextAuthorizer,
  type ResourceName,
  type Domain,
  type ActionsForResource,
  type Authorizer,
  type Authorizable,
  type BrokerAuthorizeParams,
} from "@zaytra/rbac";
import { WORKFLOW_METADATA_KEY, type WorkflowExecutionContext } from "@zaytra/workflow-runtime";
import type { BrokerAuthorizeResult } from "../broker/BrokerAuthorizeResult.js";
import type { BrokerAdminContext } from "../broker/WorkflowAuthorization.js";
import type { WorkflowPolicyDeclaration } from "@zaytra/service-config";
import {
  authorizeOptionsFromDeclaration,
  isWorkflowPolicyDeclaration,
} from "./WorkflowPolicyDeclaration.js";

// Re-export from rbac for backwards compatibility
export type {
  AuthorizeParams,
  BrokerAuthorizeParams,
  Authorizer,
  AuthProvider,
  Authorizable,
  ProtectedResourceAuthorizeParams,
} from "@zaytra/rbac";

/**
 * Authorization error thrown when access is denied
 */
export class AuthorizationError extends Error {
  constructor(
    public readonly errors: UserError[],
    public readonly resource: string,
    public readonly action: string,
  ) {
    super(`Access denied: ${resource}:${action}`);
    this.name = "AuthorizationError";
  }
}

/**
 * Policy options for @Policy on service methods and durable entrypoints.
 * All fields accept either a static value or a function that resolves the value.
 *
 * @template TParams - Type of the script params
 * @template TSelf - Type of the script instance
 * @template R - Resource type (typed to valid resources from @zaytra/rbac)
 */
export type AuthorizeOptions<
  TParams = unknown,
  TSelf extends object = Authorizable,
  R extends ResourceName = ResourceName,
> = {
  /** Resource to check authorization for (from @zaytra/rbac) */
  resource: R;
  /** Action to check (validated against resource's allowed actions) */
  action: ActionsForResource<R> | ((self: TSelf, params: TParams) => ActionsForResource<R>);
  /**
   * Organization ID for authorization.
   */
  organizationId?: string | ((self: TSelf, params: TParams) => string);
  /**
   * Organization slug (name) for authorization.
   * Will be resolved to organization ID via resolveOrganizationId().
   * Use this OR organizationId, not both.
   */
  organizationName?: string | ((self: TSelf, params: TParams) => string);
  /**
   * Domain scope (e.g., "project:uuid", "org").
   * Can be a string or a function that extracts it from instance/params.
   */
  domain?: Domain | ((self: TSelf, params: TParams) => Domain | string);
  /** Subject (user ID) for authorization. */
  subject?: string | ((self: TSelf, params: TParams) => string);
};

const POLICY_METADATA_KEY = Symbol("broker:policy");
const POLICY_DECLARATION_METADATA_KEY = Symbol.for("broker:policy-declaration");
const POLICY_WRAPPER_KEY = Symbol("broker:policy-wrapper");
const WORKFLOW_ADMISSION_ERROR = Symbol.for("zaytra.dbos.workflow-admission-error");

type PolicyDecorator = <T>(
  _target: object,
  _propertyKey: string | symbol,
  descriptor: TypedPropertyDescriptor<T>,
) => TypedPropertyDescriptor<T>;

/**
 * Method decorator that checks authorization before executing.
 * Regular methods use Authorizable.authProvider. Workflow entrypoints use a
 * verified Admin Context on first start and IAM on DBOS recovery.
 *
 * @param options - Authorization options (resource, action, organizationId)
 *
 * A data policy (`WorkflowPolicyDeclaration`: paths instead of closures) is evaluated the same way as
 * admission by declaration, and is stored in metadata: the workflow declaration is built from it.
 *
 * @example
 * class UpdateProfileWorkflow extends BrokerWorkflows {
 *   @Workflow("updateProfile")
 *   @Policy({ resource: "org.roles", action: "write", organizationPath: "organizationId" })
 *   async run(input: UpdateProfileInput) { ... }
 * }
 */
export function Policy(options: WorkflowPolicyDeclaration): PolicyDecorator;
export function Policy<TParams>(options: AuthorizeOptions<TParams>): PolicyDecorator;
export function Policy<TParams, TSelf extends object>(
  options: AuthorizeOptions<TParams, TSelf>,
): PolicyDecorator;
export function Policy<TParams = unknown, TSelf extends object = Authorizable>(
  input: AuthorizeOptions<TParams, TSelf> | WorkflowPolicyDeclaration,
): PolicyDecorator {
  const declaration = isWorkflowPolicyDeclaration(input) ? { ...input } : undefined;
  const options = (
    declaration ? authorizeOptionsFromDeclaration(declaration) : input
  ) as AuthorizeOptions<TParams, TSelf>;
  return function <T>(
    target: object,
    propertyKey: string | symbol,
    descriptor: TypedPropertyDescriptor<T>,
  ): TypedPropertyDescriptor<T> {
    Reflect.defineMetadata(
      POLICY_DECLARATION_METADATA_KEY,
      [
        ...((Reflect.getOwnMetadata(POLICY_DECLARATION_METADATA_KEY, target, propertyKey) as
          (WorkflowPolicyDeclaration | null)[] | undefined) ?? []),
        declaration ?? null,
      ],
      target,
      propertyKey,
    );
    const existingPolicies =
      (Reflect.getOwnMetadata(POLICY_METADATA_KEY, target, propertyKey) as AuthorizeOptions[]) ??
      [];
    Reflect.defineMetadata(
      POLICY_METADATA_KEY,
      [...existingPolicies, options],
      target,
      propertyKey,
    );

    if (isWorkflowEntrypoint(target, propertyKey)) {
      throw new Error(
        "@Workflow must be declared above @Policy so recovery authorization runs inside DBOS",
      );
    }

    const currentMethod = descriptor.value as
      (Function & { [POLICY_WRAPPER_KEY]?: true }) | undefined;
    if (currentMethod?.[POLICY_WRAPPER_KEY]) {
      return descriptor;
    }

    const originalMethod = currentMethod as unknown as (
      params: TParams,
      ...args: unknown[]
    ) => Promise<unknown>;

    const policyMethod = async function (
      this: TSelf,
      params: TParams,
      ...args: unknown[]
    ): Promise<unknown> {
      if (isWorkflowEntrypoint(target, propertyKey)) {
        await authorizeWorkflowPolicies(
          this,
          propertyKey,
          params,
          args[0] as WorkflowExecutionContext | undefined,
        );
      } else {
        await authorizePolicies(this, propertyKey, params);
      }
      return originalMethod.call(this, params, ...args);
    };

    Object.defineProperty(policyMethod, POLICY_WRAPPER_KEY, { value: true });
    descriptor.value = policyMethod as unknown as T;

    return descriptor;
  };
}

export async function authorizePolicies<TParams>(
  target: object,
  propertyKey: string | symbol,
  params: TParams,
): Promise<void> {
  const provider = (target as Partial<Authorizable>).authProvider;
  if (!provider) {
    throw new Error(`@Policy requires ${target.constructor.name} to implement Authorizable`);
  }

  await evaluatePolicies(
    target,
    propertyKey,
    params,
    provider,
    () => ({}),
    (input) => Boolean(input.subject ?? provider.subject),
    subjectMissingError,
  );
}

export function hasPolicies(target: object, propertyKey: string | symbol): boolean {
  return getPolicies(target, propertyKey).length > 0;
}

/**
 * Method policies in top-down declaration order. `null` is a policy with closures, which cannot
 * be carried into the workflow declaration.
 */
export function getPolicyDeclarations(
  target: object,
  propertyKey: string | symbol,
): readonly (WorkflowPolicyDeclaration | null)[] {
  const declarations =
    (Reflect.getMetadata(POLICY_DECLARATION_METADATA_KEY, target, propertyKey) as
      (WorkflowPolicyDeclaration | null)[] | undefined) ?? [];
  // Decorators are applied bottom-up; the declaration keeps the source code order.
  return [...declarations].reverse();
}

/**
 * Root preflight. The complete verified Admin Context is consumed here and is
 * never forwarded to DBOS.
 */
export async function authorizePoliciesWithAdminContext<TParams>(
  target: object,
  propertyKey: string | symbol,
  params: TParams,
  context: BrokerAdminContext,
): Promise<void> {
  await evaluatePolicies(
    target,
    propertyKey,
    params,
    new AdminContextAuthorizer(context),
    (policy) => ({
      subject: context.user.id,
      organizationId: context.organizationId ?? undefined,
      domain: defaultWorkflowDomain(policy.resource, context.project?.id),
    }),
    (input) => Boolean(input.subject),
    workflowAuthorizationMissingError,
  );
}

/**
 * Recovery check. IAM evaluates current authorization state using only the
 * minimal durable identity and the policy resolved from the workflow input.
 */
export async function authorizePoliciesWithIam<TParams>(
  target: object,
  propertyKey: string | symbol,
  params: TParams,
  context: WorkflowExecutionContext,
  broker: WorkflowPolicyBroker,
): Promise<void> {
  const policies = getPolicies<TParams>(target, propertyKey);
  if (policies.length === 0) {
    return;
  }
  const authorization = context.authorization;
  if (
    !authorization ||
    authorization.kind !== "tenant" ||
    context.scope.kind !== "organization" ||
    context.scope.organizationId !== authorization.organizationId ||
    context.scope.projectId !== authorization.projectId
  ) {
    throw workflowAuthorizationMissingError(
      resolveAuthorizeParams(target, params, policies[0], {}),
    );
  }
  await evaluatePolicies(
    target,
    propertyKey,
    params,
    new IamWorkflowPolicyAuthorizer(broker, authorization),
    (policy) => ({
      subject: authorization.subject,
      organizationId: authorization.organizationId,
      domain: defaultWorkflowDomain(policy.resource, authorization.projectId),
    }),
    (input) => Boolean(input.subject),
    workflowAuthorizationMissingError,
  );
}

async function authorizeWorkflowPolicies<TParams>(
  target: object,
  propertyKey: string | symbol,
  params: TParams,
  context: WorkflowExecutionContext | undefined,
): Promise<void> {
  const policies = getPolicies<TParams>(target, propertyKey);
  if (policies.length === 0) {
    return;
  }
  if (!context) {
    throw workflowAuthorizationMissingError(
      resolveAuthorizeParams(target, params, policies[0], {}),
    );
  }
  const broker = (target as { broker?: WorkflowPolicyBroker }).broker;
  if (!broker) {
    throw new Error(`@Policy requires ${target.constructor.name} workflow to expose broker`);
  }
  try {
    await authorizePoliciesWithIam(target, propertyKey, params, context, broker);
  } catch (error) {
    if (error instanceof AuthorizationError) {
      Object.defineProperty(error, WORKFLOW_ADMISSION_ERROR, { value: true });
    }
    throw error;
  }
}

async function evaluatePolicies<TParams>(
  target: object,
  propertyKey: string | symbol,
  params: TParams,
  authorizer: Authorizer,
  resolveDefaults: (policy: AuthorizeOptions<TParams, object>) => PolicyAuthorizeDefaults,
  hasSubject: (input: BrokerAuthorizeParams) => boolean,
  createUnauthenticatedError: (policy: PolicyIdentity) => AuthorizationError,
): Promise<void> {
  const policies = getPolicies<TParams>(target, propertyKey);
  let firstDenied: AuthorizationError | undefined;

  for (const policy of policies) {
    const input = resolveAuthorizeParams(target, params, policy, resolveDefaults(policy));
    if (!hasSubject(input)) {
      firstDenied ??= createUnauthenticatedError(input);
      continue;
    }
    if (!(await authorizer.authorize(input))) {
      firstDenied ??= deniedError(input);
    }
  }

  if (firstDenied) {
    throw firstDenied;
  }
}

class IamWorkflowPolicyAuthorizer implements Authorizer {
  constructor(
    private readonly broker: WorkflowPolicyBroker,
    private readonly authorization: NonNullable<WorkflowExecutionContext["authorization"]>,
  ) {}

  async authorize(params: BrokerAuthorizeParams): Promise<boolean> {
    if (!workflowScopeMatches(params, this.authorization)) {
      return false;
    }
    const result = await this.broker.call<BrokerAuthorizeResult, BrokerAuthorizeParams>(
      "iam.authorize",
      params,
    );
    return result.allowed;
  }
}

function getPolicies<TParams>(
  target: object,
  propertyKey: string | symbol,
): AuthorizeOptions<TParams, object>[] {
  return (
    (Reflect.getMetadata(POLICY_METADATA_KEY, target, propertyKey) as AuthorizeOptions<
      TParams,
      object
    >[]) ?? []
  );
}

function resolveAuthorizeParams<TParams, TSelf extends object>(
  self: TSelf,
  params: TParams,
  options: AuthorizeOptions<TParams, TSelf>,
  defaults: PolicyAuthorizeDefaults,
): BrokerAuthorizeParams {
  const organizationId = resolveValue(options.organizationId, self, params);
  const organizationName = resolveValue(options.organizationName, self, params);
  return {
    resource: options.resource,
    action: resolveValue(options.action, self, params)!,
    organizationId:
      organizationId ?? (organizationName === undefined ? defaults.organizationId : undefined),
    organizationName,
    domain: resolveValue(options.domain, self, params) ?? defaults.domain,
    subject: resolveValue(options.subject, self, params) ?? defaults.subject,
  };
}

function resolveValue<TSelf, TParams, TValue>(
  value: TValue | ((self: TSelf, params: TParams) => TValue) | undefined,
  self: TSelf,
  params: TParams,
): TValue | undefined {
  return typeof value === "function"
    ? (value as (self: TSelf, params: TParams) => TValue)(self, params)
    : value;
}

function workflowScopeMatches(
  input: BrokerAuthorizeParams,
  authorization: NonNullable<WorkflowExecutionContext["authorization"]>,
): boolean {
  if (
    authorization.kind !== "tenant" ||
    input.subject !== authorization.subject ||
    input.organizationId !== authorization.organizationId
  ) {
    return false;
  }
  return (
    input.domain === "org" ||
    (authorization.projectId !== undefined && input.domain === `project:${authorization.projectId}`)
  );
}

function defaultWorkflowDomain(resource: string, projectId?: string): string {
  return resource.startsWith("project.") && projectId ? `project:${projectId}` : "org";
}

function subjectMissingError(policy: PolicyIdentity): AuthorizationError {
  return new AuthorizationError(
    [
      {
        code: "UNAUTHENTICATED",
        message: "Access denied: Subject is missing",
        field: null,
      },
    ],
    policy.resource,
    policy.action,
  );
}

function workflowAuthorizationMissingError(policy: PolicyIdentity): AuthorizationError {
  return new AuthorizationError(
    [
      {
        code: "UNAUTHENTICATED",
        message: "Access denied: Workflow authorization context is missing",
        field: null,
      },
    ],
    policy.resource,
    policy.action,
  );
}

function deniedError(policy: PolicyIdentity): AuthorizationError {
  return new AuthorizationError(
    [
      {
        code: "FORBIDDEN",
        message: `Access denied: ${policy.resource}:${policy.action}`,
        field: null,
      },
    ],
    policy.resource,
    policy.action,
  );
}

interface PolicyIdentity {
  readonly resource: string;
  readonly action: string;
}

interface PolicyAuthorizeDefaults {
  readonly subject?: string;
  readonly organizationId?: string;
  readonly domain?: string;
}

interface WorkflowPolicyBroker {
  call<TResult = unknown, TParams = unknown>(action: string, params?: TParams): Promise<TResult>;
}

function isWorkflowEntrypoint(target: object, propertyKey: string | symbol): boolean {
  if (propertyKey !== "run") {
    return false;
  }
  return Boolean(Reflect.getOwnMetadata(WORKFLOW_METADATA_KEY, target, propertyKey));
}
