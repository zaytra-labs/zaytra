import type { FastifyPluginAsync } from "fastify";
import { AppExtensionDefinitionSchema } from "@zaytra/admin-contract";
import { z } from "zod";

const appCodePattern = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
const semverPattern =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;

const AppCapabilitySchema = z
  .object({
    key: z.string().min(1),
    assignmentMode: z.enum(["project", "resource"]).optional(),
    /** Discovery cardinality; broadcast callers enumerate routes and invoke each target explicitly. */
    routingMode: z.enum(["single", "broadcast"]),
    operations: z.record(z.string(), z.string().min(1)),
  })
  .strict();

const AppLifecycleSchema = z
  .object({
    installWorkflow: z.string().min(1).optional(),
    updateWorkflow: z.string().min(1).optional(),
    suspendAction: z.string().min(1).optional(),
    resumeAction: z.string().min(1).optional(),
    uninstallWorkflow: z.string().min(1).optional(),
    healthAction: z.string().min(1).optional(),
    readinessAction: z.string().min(1),
    checkReadinessAction: z.string().min(1),
    endpointChangedAction: z.string().min(1).optional(),
  })
  .strict();

export const APP_WORKFLOW_NAME_PATTERN = /^[A-Za-z][A-Za-z0-9]*$/;

/**
 * Deployment of one App workflow or saga. The Apps service derives its DBOS workflow declarations
 * from these entries, so a new App never requires editing the Apps service.
 */
const AppWorkflowDeclarationSchema = z
  .object({
    /** Periodic recovery sweep; event-driven calls remain the primary trigger. */
    intervalMs: z.number().int().min(60_000).optional(),
    /** `direct` runs in the API runtime; `queued` runs on a worker group of the Apps service. */
    execution: z.enum(["direct", "queued"]).default("direct"),
    group: z.string().min(1).optional(),
    queue: z.string().min(1).optional(),
    partition: z.enum(["global", "organization", "project"]).optional(),
    policies: z
      .array(
        z
          .object({
            resource: z.string().min(1),
            action: z.string().min(1),
            organizationPath: z.string().min(1).optional(),
            projectPath: z.string().min(1).optional(),
            domain: z.string().min(1).optional(),
            subjectPath: z.string().min(1).optional(),
          })
          .strict(),
      )
      .default([]),
  })
  .strict()
  .superRefine((workflow, context) => {
    const queued = workflow.execution === "queued";
    if (queued !== Boolean(workflow.queue && workflow.group)) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["queue"],
        message: "Queued workflows need a queue and group; direct workflows have neither",
      });
    }
    if (!queued && workflow.partition) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["partition"],
        message: "Direct workflows are not partitioned",
      });
    }
  });

export type AppWorkflowDeclaration = z.infer<typeof AppWorkflowDeclarationSchema>;

const AppWorkflowsSchema = z
  .record(z.string().regex(APP_WORKFLOW_NAME_PATTERN), AppWorkflowDeclarationSchema)
  .prefault({});

const AppGraphQLManifestSchema = z
  .object({
    admin: z.boolean().default(false),
  })
  .strict();

/** Name of an App installation secret. */
export const APP_SECRET_NAME_PATTERN = /^[A-Za-z0-9_.-]{1,128}$/;

/**
 * Ownership of installation secrets. Names listed in `adminWritable` are platform-managed: an
 * authorized Admin may set and replace them through the generic secret operation. Every other
 * name belongs to the App and is written only through staging and activation of immutable
 * generations; the platform rejects generic writes to it.
 */
const AppSecretsSchema = z
  .object({
    adminWritable: z
      .array(z.string().regex(APP_SECRET_NAME_PATTERN))
      .max(32)
      .refine((names) => new Set(names).size === names.length, "Secret names must be unique"),
  })
  .strict();

const AppIconSchema = z
  .object({
    url: z.string().trim().min(1).max(2_048),
    alt: z.string().trim().min(1).max(255),
  })
  .strict();

const AppManifestV1Schema = z
  .object({
    schemaVersion: z.literal(1),
    code: z.string().regex(appCodePattern),
    version: z.string().regex(semverPattern),
    displayName: z.string().trim().min(1),
    description: z.string().trim().min(1),
    http: z.object({ public: z.boolean() }).strict(),
    lifecycle: AppLifecycleSchema,
    permissions: z.array(z.string().min(1)).default([]),
    capabilities: z.array(AppCapabilitySchema).default([]),
    workflows: AppWorkflowsSchema,
    graphql: AppGraphQLManifestSchema.prefault({ admin: false }),
    secrets: AppSecretsSchema.prefault({ adminWritable: [] }),
  })
  .strict();

export const AppManifestV2Schema = z
  .object({
    schemaVersion: z.literal(2),
    code: z.string().regex(appCodePattern),
    version: z.string().regex(semverPattern),
    displayName: z.string().trim().min(1),
    description: z.string().trim().min(1),
    icon: AppIconSchema,
    http: z.object({ public: z.boolean() }).strict(),
    lifecycle: AppLifecycleSchema,
    permissions: z.array(z.string().min(1)).default([]),
    capabilities: z.array(AppCapabilitySchema).default([]),
    workflows: AppWorkflowsSchema,
    graphql: AppGraphQLManifestSchema.prefault({ admin: false }),
    secrets: AppSecretsSchema,
    /**
     * App UI embedded in the shell (remote `local:<code>`): allowed only for a platform App. The UI
     * of a project App (`apps/<code>/admin/`) is built by `zaytra admin build`, and this field is
     * not set for it.
     */
    admin: AppExtensionDefinitionSchema.optional(),
  })
  .strict();

export const AppManifestSchema = z
  .discriminatedUnion("schemaVersion", [AppManifestV1Schema, AppManifestV2Schema])
  .superRefine((manifest, context) => {
    if (manifest.http.public !== Boolean(manifest.lifecycle.endpointChangedAction)) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["lifecycle", "endpointChangedAction"],
        message: "HTTP surface requires an endpoint changed action",
      });
    }
    for (const key of ["installWorkflow", "updateWorkflow", "uninstallWorkflow"] as const) {
      const workflow = manifest.lifecycle[key];
      if (workflow && !Object.hasOwn(manifest.workflows, workflow)) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["lifecycle", key],
          message: `Lifecycle workflow "${workflow}" must be declared in workflows`,
        });
      }
    }
  });

export type AppManifest = z.infer<typeof AppManifestSchema>;
export type AppManifestV2 = z.infer<typeof AppManifestV2Schema>;

/** Platform-managed secret names an authorized Admin may write through the generic operation. */
export function adminWritableSecretNames(manifest: AppManifest): ReadonlySet<string> {
  return new Set(manifest.secrets.adminWritable);
}

export function defineAppManifest(input: z.input<typeof AppManifestV2Schema>): AppManifestV2 {
  return Object.freeze(AppManifestSchema.parse(input) as AppManifestV2);
}

export interface AppExecutionContext {
  readonly appCode: string;
  readonly installationId: string;
  readonly organizationId: string;
  readonly projectId: string;
  /** Manifest version accepted by the installation; the deployed code may be newer. */
  readonly appVersion: string;
  readonly locale?: string;
  readonly grantedScopes: readonly string[];
  readonly operationId?: string;
  readonly actor?: {
    readonly type: "USER" | "APP" | "SERVICE" | "SYSTEM";
    readonly id?: string;
  };
  readonly correlationId?: string;
}

export interface AppDurableContextRef {
  readonly schemaVersion: 1;
  readonly appCode: string;
  readonly installationId: string;
  readonly organizationId: string;
  readonly projectId: string;
  readonly appVersion: string;
  readonly locale?: string;
  readonly operationId?: string;
  readonly actor?: AppExecutionContext["actor"];
  readonly correlationId?: string;
  /** Request metadata copied from a command's durable context when available. */
  readonly requestId?: string;
  readonly userId?: string;
}

export interface AppWorkflowInvocation<TInput> {
  readonly context: AppDurableContextRef;
  readonly input: TInput;
}

export type AppInstallationStatus =
  | "PENDING_CONSENT"
  | "INSTALLING"
  | "ACTIVE"
  | "INSTALL_FAILED"
  | "SUSPENDING"
  | "SUSPENDED"
  | "RESUMING"
  | "UPDATING"
  | "UPDATE_FAILED"
  | "UNINSTALLING"
  | "UNINSTALLED"
  | "UNINSTALL_FAILED";

export type AppLifecycleOperationType = "INSTALL" | "UPDATE" | "SUSPEND" | "RESUME" | "UNINSTALL";

export interface AppInstallInput {
  readonly version: string;
  readonly configuration: Readonly<Record<string, unknown>>;
}

export interface AppUpdateInput {
  readonly previousVersion: string;
  readonly targetVersion: string;
  readonly configuration: Readonly<Record<string, unknown>>;
}

export interface AppSuspendInput {
  readonly installationId: string;
}

export interface AppResumeInput {
  readonly installationId: string;
}

export interface AppUninstallInput {
  readonly version: string;
}

export interface AppExecutionContextAccessor {
  current(): Readonly<AppExecutionContext>;
}

export interface AppExecutionContextManager extends AppExecutionContextAccessor {
  run<TResult>(context: Readonly<AppExecutionContext>, callback: () => TResult): TResult;
}

export interface AppLogger {
  debug(message: string, ...optionalParams: unknown[]): void;
  log(message: string, ...optionalParams: unknown[]): void;
  warn(message: string, ...optionalParams: unknown[]): void;
  error(message: string, ...optionalParams: unknown[]): void;
}

export interface AppWorkflow<TInput = unknown, TResult = unknown> {
  run(input: TInput): Promise<TResult> | TResult;
}

export interface AppSaga<TInput = unknown, TResult = unknown> {
  run(input: TInput): Promise<TResult> | TResult;
}

export interface AppBrokerCallContext {
  readonly caller: {
    readonly kind: "action" | "event";
    readonly service: string;
  };
  readonly app?: Readonly<AppExecutionContext>;
}

/**
 * Structured failure an App throws from a capability handler. The Apps platform carries only
 * `code`, `retryable` and `effect` to the calling service; the message stays inside the App, so it
 * may describe the cause but must never be relied on by callers.
 */
export class AppCapabilityError extends Error {
  readonly retryable: boolean;
  /** Whether the failed handler may have changed provider state. */
  readonly effect: "NOT_APPLIED" | "UNKNOWN";

  constructor(
    readonly code: string,
    options?: {
      retryable?: boolean;
      effect?: "NOT_APPLIED" | "UNKNOWN";
      message?: string;
      cause?: unknown;
    },
  ) {
    super(
      options?.message ?? code,
      options?.cause === undefined ? undefined : { cause: options.cause },
    );
    this.name = "AppCapabilityError";
    this.retryable = options?.retryable ?? false;
    this.effect = options?.effect ?? "UNKNOWN";
  }
}

export type AppActionHandler<TParams = unknown, TResult = unknown> = (
  params: TParams | undefined,
  context: AppBrokerCallContext,
) => Promise<TResult> | TResult;

export interface AppActionMetadata {
  /** Marks the action as free of side effects. Unmarked actions are treated as mutating. */
  readonly readOnly?: boolean;
  readonly retryPolicy?: {
    readonly maxAttempts: number;
    readonly intervalSeconds: number;
    readonly backoffRate: number;
  };
}

export type AppIdempotencyContext =
  | {
      readonly source: "client";
      readonly clientKey: string;
      readonly organizationId: string;
      readonly apiKeyId: string;
    }
  | {
      readonly source: "workflow";
      readonly organizationId?: string;
      readonly workflowId: string;
      readonly stepId: string;
      readonly callId?: string;
    }
  | {
      readonly source: "content";
      readonly organizationId?: string;
      readonly resourceId: string;
      readonly operation: string;
      readonly content?: unknown;
      readonly contentHash?: string;
    }
  | {
      readonly source: "time-window";
      readonly organizationId?: string;
      readonly resourceId: string;
      readonly operation: string;
      readonly content?: unknown;
      readonly contentHash?: string;
      readonly requestTimestamp: number;
      readonly windowMs: number;
    };

export interface AppWorkflowStartOptions {
  readonly workflowId?: string;
  readonly queueName?: string;
  readonly enqueueOptions?: {
    readonly queuePartitionKey?: string;
    readonly deduplicationID?: string;
    readonly priority?: number;
    readonly delaySeconds?: number;
  };
  readonly duplicationPolicy?: "reject" | "return-existing";
  readonly timeoutMS?: number;
  readonly adminContext?: unknown;
}

export interface AppScheduleDefinition {
  readonly workflow: string;
  readonly intervalMs: number;
}

export interface AppBroker {
  register<TParams = unknown, TResult = unknown>(
    action: string,
    handler: AppActionHandler<TParams, TResult>,
    metadata?: AppActionMetadata,
  ): void;
  registerWorkflow(name: string, workflow: AppWorkflow): void;
  registerSaga(name: string, saga: AppSaga): void;
  registerSchedule(localName: string, definition: AppScheduleDefinition): void;
  startWorkflow<TInput = unknown>(
    name: string,
    input: TInput,
    idempotency: AppIdempotencyContext,
    options?: AppWorkflowStartOptions,
  ): Promise<{ workflowId: string; status: "started" }>;
  call<TResult = unknown, TParams = unknown>(
    qualifiedAction: string,
    input?: TParams,
  ): Promise<TResult>;
  runWorkflow<TResult = unknown, TInput = unknown>(
    qualifiedWorkflow: string,
    input: TInput,
    idempotency: AppIdempotencyContext,
    options?: AppWorkflowStartOptions,
  ): Promise<TResult>;
}

export interface AppDeploymentConfig {
  readonly enabled: boolean;
  readonly required: boolean;
  /** Deployment environment; set by the Apps host, the App configuration cannot override it. */
  readonly environment: string;
  /**
   * live — staging and production: simulators, test modes and unsafe allowances are forbidden.
   * sandbox — local development and e2e.
   */
  readonly mode: "live" | "sandbox";
  readonly [key: string]: unknown;
}

/**
 * Why a call reaches an installation. ADMISSION starts new work and needs an ACTIVE installation.
 * SERVICING continues work already accepted (callbacks, reconcile, completion of an existing
 * operation) and is allowed while the installation is updated or while a stop protocol checks its
 * obligations. CONFIGURATION repairs configuration (credentials, revalidate) outside ACTIVE and
 * never admits new work.
 */
export type AppServingPurpose = "ADMISSION" | "SERVICING" | "CONFIGURATION";

export interface AppContextResolutionReference {
  readonly appCode: string;
  readonly installationId: string;
  readonly operationId?: string;
  /** Defaults to ADMISSION. */
  readonly servingPurpose?: AppServingPurpose;
}

export interface ActiveAppContextResolutionReference {
  readonly appCode: string;
  readonly projectName: string;
}

export interface AppInvocationContextRef {
  /** Actor verified by the platform caller, never accepted from App input. */
  readonly actor?: AppExecutionContext["actor"];
  readonly installationId: string;
  readonly operationId?: string;
  readonly correlationId?: string;
  /** Defaults to ADMISSION. */
  readonly servingPurpose?: AppServingPurpose;
}

export interface AppInstallationContextProvider {
  resolve(
    reference: Readonly<AppContextResolutionReference>,
  ): Promise<Readonly<AppExecutionContext>>;
  resolveActive(
    reference: Readonly<ActiveAppContextResolutionReference>,
  ): Promise<Readonly<AppExecutionContext>>;
}

/**
 * Installation secrets. Every method is always provided by the host, so an App that declares key
 * generations never needs a runtime check for a missing method.
 */
export interface AppSecretResolver {
  revision(): Promise<string>;
  resolve(name: string): Promise<string>;
  /**
   * Stages an App-managed key generation, bound to the installation and the acting user. Names the
   * manifest declares Admin-writable are platform-managed and cannot be staged.
   */
  stage(name: string, value: string): Promise<{ secretHandle: string; expiresAt: string }>;
  resolveStaged(secretHandle: string): Promise<string>;
  /**
   * Stores the staged value under its staged name. Replay with the same requestKey returns the same
   * name without resolving the consumed handle again; several handles may share one requestKey. A
   * name is never overwritten or reused, even after revocation (APP_SECRET_NAME_ALREADY_USED).
   */
  activate(secretHandle: string, requestKey: string): Promise<{ name: string }>;
  /** Revokes an active secret of the current installation; idempotent; the name stays taken. */
  revoke(name: string): Promise<void>;
}

export interface AppConfigurationResolver {
  resolve(): Promise<Readonly<Record<string, unknown>>>;
}

export interface AppHostContext {
  readonly http: AppHttpHost;
  readonly broker: AppBroker;
  readonly config: AppDeploymentConfig;
  readonly configuration: AppConfigurationResolver;
  readonly databaseClient: unknown;
  /** Host-owned transactional datasource for bundled App durable database steps. */
  readonly transactionDataSource?: unknown;
  /** Revalidate the current human actor against IAM before a new Admin side effect. */
  readonly authorize: (resource: string, action: "read" | "write") => Promise<void>;
  readonly logger: AppLogger;
  readonly installations: AppInstallationContextProvider;
  readonly executionContext: AppExecutionContextManager;
  readonly secrets: AppSecretResolver;
}

export type AppRuntimeStatus = "REGISTERED" | "STARTING" | "READY" | "FAILED" | "STOPPED";

export interface AppRuntimeHealth {
  readonly status: "healthy" | "degraded" | "unhealthy";
  readonly message?: string;
}

export interface ZaytraApp {
  register(): Promise<void> | void;
  start(): Promise<void> | void;
  stop(): Promise<void> | void;
  health(): Promise<AppRuntimeHealth>;
}

export interface AppGraphQLHandlerContext {
  /** The hosted App instance created by the composition root. */
  readonly instance: ZaytraApp;
  readonly app: Readonly<AppExecutionContext>;
  readonly host: AppHostContext;
  readonly requestId: string;
  readonly requestTimestamp: number;
  readonly adminContext?: Readonly<{
    readonly user: {
      readonly id: string;
    };
    readonly organizationId: string | null;
    readonly project: {
      readonly id: string;
      readonly organizationId: string;
    } | null;
    readonly permissions: readonly {
      readonly domain: string;
      readonly resource: string;
      readonly action: string;
    }[];
    readonly isOrganizationOwner: boolean;
  }>;
}

export type AppGraphQLFieldHandler<
  TParent = unknown,
  TArgs = Record<string, unknown>,
  TResult = unknown,
> = (parent: TParent, args: TArgs, context: AppGraphQLHandlerContext) => Promise<TResult> | TResult;

export type AppGraphQLHandlerDefinition =
  | {
      readonly kind: "action";
      readonly action: string;
    }
  | {
      readonly kind: "handler";
      readonly handler: AppGraphQLFieldHandler;
    };

export interface AppGraphQLModuleDefinition {
  /**
   * Resolver mapping using "Type.field" keys.
   */
  readonly handlers: Readonly<Record<string, AppGraphQLHandlerDefinition>>;
}

export interface AppGraphQLDefinition {
  readonly admin?: AppGraphQLModuleDefinition;
}

export const appGraphQL = Object.freeze({
  action(action: string): AppGraphQLHandlerDefinition {
    const normalized = action.trim();
    if (!normalized || normalized.includes(".")) {
      throw new Error("App GraphQL action must be a non-empty local name");
    }
    return Object.freeze({
      kind: "action" as const,
      action: normalized,
    });
  },

  handler(handler: AppGraphQLFieldHandler): AppGraphQLHandlerDefinition {
    return Object.freeze({
      kind: "handler" as const,
      handler,
    });
  },
});

export interface ZaytraAppDefinition {
  readonly manifest: AppManifest;
  readonly create: (host: AppHostContext) => ZaytraApp;
  readonly graphql?: AppGraphQLDefinition;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  readonly http?: AppHttpDefinition<any>;
  /** Test App: the Apps host refuses to start it in live mode. */
  readonly sandboxOnly?: true;
}

export function defineApp(definition: ZaytraAppDefinition): ZaytraAppDefinition {
  AppManifestSchema.parse(definition.manifest);
  if (definition.manifest.http.public !== Boolean(definition.http)) {
    throw new Error("APP_HTTP_DEFINITION_MISMATCH");
  }
  return Object.freeze(definition);
}

/**
 * Public HTTP surface of an App. The composition root creates the App, builds the narrow request
 * handlers from it with `handlers` and passes them to the plugin; no module-level registry of App
 * instances is needed. Handlers resolve tenant state from the request's execution context, never
 * from fields of the App instance.
 */
/** Minimal pg-compatible client the host passes to bundled Apps with a database. */
export interface AppDatabaseClient {
  query(text: string, values?: unknown[]): Promise<unknown>;
}

/**
 * Typed access to `host.databaseClient` with an early, explicit failure: an App that needs its
 * database learns at bootstrap that the host did not provide one, instead of failing on the
 * first query after repeated unsafe casts.
 */
export function requireAppDatabaseClient(
  host: Pick<AppHostContext, "databaseClient">,
): AppDatabaseClient {
  const client = host.databaseClient;
  if (
    !client ||
    typeof client !== "object" ||
    typeof (client as { query?: unknown }).query !== "function"
  ) {
    throw new TypeError("APP_DATABASE_CLIENT_REQUIRED");
  }
  return client as AppDatabaseClient;
}

export interface AppHttpDefinition<THandlers = undefined> {
  readonly plugin: FastifyPluginAsync<AppHttpPluginOptions<THandlers>>;
  readonly handlers?: (app: ZaytraApp) => THandlers;
}
export interface AppHttpPluginOptions<THandlers = undefined> {
  readonly host: AppHostContext;
  readonly handlers: THandlers;
}
export interface AppHttpHost {
  /**
   * Public URL of the installation's HTTP surface. `validUntil` leases the URL: after a planned
   * receiver token rotation it keeps being accepted until `validUntil + grace`. A lease beyond the
   * platform ceiling is refused with `APP_HTTP_LEASE_UNAVAILABLE` (effect NOT_APPLIED) and is
   * never shortened silently, so an App requests its mandatory callback URL before it reaches the
   * provider and creates nothing it cannot serve. An emergency revocation ends every lease.
   */
  publicUrl(path: string, options: { validUntil: string | null }): Promise<string>;
}
/**
 * Rate limit class of a public route: `callback` for provider server-to-server deliveries,
 * `launch` for pages a user opens. Declared as `config: { appHttpRoute }` on the route; without it
 * GET/HEAD routes are launches and the others callbacks.
 */
export type AppHttpRouteKind = "callback" | "launch";
export interface AppHttpRequestContext {
  readonly signal: AbortSignal;
  readonly deadlineAt: string;
}
/** Access the host request context without relying on Fastify declaration merging. */
export function getAppHttpContext(request: object): AppHttpRequestContext {
  const context = (request as { appHttp?: AppHttpRequestContext }).appHttp;
  if (!context || !context.signal || typeof context.deadlineAt !== "string") {
    throw new TypeError("APP_HTTP_CONTEXT_REQUIRED");
  }
  return context;
}
export interface AppEndpointChangedInput {
  readonly tokenId: string;
  /** REVOKED: an emergency revocation replaced every earlier URL; re-register the endpoint. */
  readonly reason: "ISSUED" | "ROTATED" | "REVOKED";
}
declare module "fastify" {
  interface FastifyRequest {
    appHttp: AppHttpRequestContext;
  }
  interface FastifyContextConfig {
    appHttpRoute?: AppHttpRouteKind;
  }
}

export * from "./persistence.js";
export * from "./outboundHttp.js";

export * from "./workflows.js";

export * from "./capabilities.js";

export * from "./readiness.js";
