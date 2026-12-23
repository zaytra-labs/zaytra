import { deliverProtectedNotification, isProtectedNotification } from "./ProtectedNotification.js";
import { KernelError } from "@zaytra/service-runtime";
import { serviceHasRole } from "@zaytra/service-config";
import { platformEventOwner } from "@zaytra/event-contracts/platform";
import { Injectable } from "@nestjs/common";
import type {
  AppActionHandler,
  AppActionMetadata,
  AppBroker,
  AppDurableContextRef,
  AppExecutionContext,
  AppIdempotencyContext,
  AppManifest,
  AppSaga,
  AppScheduleDefinition,
  AppWorkflow,
  AppWorkflowInvocation,
  AppWorkflowStartOptions,
} from "@zaytra/app-sdk";
import type {
  IdempotencyContext,
  BrokerWorkflowStartOptions,
  ServiceBroker,
} from "@zaytra/service-runtime";
import { AppContextRunner, appWorkflowAuthority } from "./AppContextRunner.js";
import type { PlatformAppInstallationContextProvider } from "./AppInstallationContextProvider.js";
import { assertAppOutboundContractAllowed } from "./AppManifestContracts.js";
import { appWorkflowInstanceName } from "./app-discovery.js";
import { AppOutboundAuthorizationError } from "./AppOutboundAuthorizationError.js";
import type { AppScheduleOutcomeRecorder } from "./AppScheduleOutcomeStore.js";
const AppWorkflowActivation =
  serviceHasRole("apps", "api") || serviceHasRole("apps", "worker")
    ? (await import("./AppWorkflowActivation.js")).AppWorkflowActivation
    : undefined;

interface CreateAppBrokerInput {
  readonly appCode: string;
  readonly manifest: AppManifest;
  readonly broker: ServiceBroker;
  readonly contextRunner: AppContextRunner;
  readonly installations: PlatformAppInstallationContextProvider;
  readonly scheduleOutcomes: AppScheduleOutcomeRecorder;
}

interface FacadeRegistration {
  readonly actions: Set<string>;
  readonly readOnlyActions: Set<string>;
  readonly workflows: Set<string>;
  readonly schedules: Map<string, AppScheduleDefinition>;
}

@Injectable()
export class AppBrokerFacadeFactory {
  private readonly registrations = new Map<string, FacadeRegistration>();

  hasRegisteredAction(appCode: string, action: string): boolean {
    return this.registrations.get(appCode)?.actions.has(action) ?? false;
  }

  hasReadOnlyAction(appCode: string, action: string): boolean {
    return this.registrations.get(appCode)?.readOnlyActions.has(action) ?? false;
  }

  hasRegisteredWorkflow(appCode: string, workflow: string): boolean {
    return this.registrations.get(appCode)?.workflows.has(workflow) ?? false;
  }

  listSchedules(): readonly { appCode: string; name: string; definition: AppScheduleDefinition }[] {
    return [...this.registrations].flatMap(([appCode, registration]) =>
      [...registration.schedules].map(([name, definition]) => ({ appCode, name, definition })),
    );
  }

  create(input: CreateAppBrokerInput): AppBroker {
    if (this.registrations.has(input.appCode)) {
      throw new Error(`App broker "${input.appCode}" already exists`);
    }

    const registration: FacadeRegistration = {
      actions: new Set(),
      readOnlyActions: new Set(),
      workflows: new Set(),
      schedules: new Map(),
    };
    this.registrations.set(input.appCode, registration);

    const qualifyLocal = (name: string): string => {
      const localName = name.trim();
      if (!localName || localName.includes(".")) {
        throw new Error(`App "${input.appCode}" contract must be a non-empty local name`);
      }
      return `apps.${input.appCode}.${localName}`;
    };

    const currentContext = (): Readonly<AppExecutionContext> => {
      const context = input.contextRunner.current();
      if (context.appCode !== input.appCode) {
        throw new Error(
          `App context mismatch: expected "${input.appCode}", received "${context.appCode}"`,
        );
      }
      return context;
    };

    const registerDurableContract = (
      kind: "workflow" | "saga",
      name: string,
      workflow: AppWorkflow | AppSaga,
    ): void => {
      const qualifiedName = qualifyLocal(name);
      // The deployment declaration of App workflows is derived from the manifest; an undeclared
      // workflow would have no DBOS declaration and could never be admitted.
      if (!Object.hasOwn(input.manifest.workflows, name.trim())) {
        throw new KernelError("APP_WORKFLOW_NOT_DECLARED", "APP_WORKFLOW_NOT_DECLARED");
      }
      if (registration.workflows.has(qualifiedName)) {
        throw new Error(
          `${kind === "workflow" ? "Workflow" : "Saga"} "${qualifiedName}" already registered`,
        );
      }
      const instanceName = appWorkflowInstanceName(input.appCode, name.trim());
      if (!serviceHasRole("apps", "api") && !serviceHasRole("apps", "worker")) {
        registration.workflows.add(qualifiedName);
        return;
      }
      const activation = new AppWorkflowActivation!({
        instanceName,
        manifest: input.manifest,
        workflow,
        installations: input.installations,
        contextRunner: input.contextRunner,
        scheduleOutcomes: input.scheduleOutcomes,
      });
      input.broker.getWorkflowRegistry().register(qualifiedName, activation);
      registration.workflows.add(qualifiedName);
    };

    const prepareWorkflow = <TParams>(
      name: string,
      params: TParams,
      idempotency: AppIdempotencyContext,
      options?: AppWorkflowStartOptions,
    ) => {
      const context = currentContext();
      const qualifiedName = name.includes(".") ? name : qualifyLocal(name);
      assertAppOutboundContractAllowed(input.manifest, qualifiedName, context.grantedScopes);
      const own = qualifiedName.startsWith(`apps.${input.appCode}.`);
      const hostedWorkflow =
        own && input.broker.getWorkflowRegistry().list().includes(qualifiedName);
      if (own && !registration.workflows.has(qualifiedName) && !hostedWorkflow) {
        throw new Error(`App workflow "${qualifiedName}" is not registered`);
      }
      const commandContext = durableCommandContext(params);
      const invocation: AppWorkflowInvocation<TParams> = Object.freeze({
        context: Object.freeze({
          ...toDurableContextRef(context),
          ...(commandContext
            ? { locale: commandContext.locale, requestId: commandContext.requestId }
            : {}),
          ...(context.actor?.type === "USER" ? { userId: context.actor.id } : {}),
        }),
        input: params,
      });
      const {
        adminContext: _ignored,
        workflowContext: _untrusted,
        scheduledFor: _schedule,
        ...startOptions
      } = (options ?? {}) as BrokerWorkflowStartOptions;
      const scope = `apps:${context.installationId}:${qualifiedName}`;
      return {
        qualifiedName,
        params: own ? invocation : platformWorkflowInput(params, context, qualifiedName),
        idempotency: scopeIdempotency(idempotency, context, scope),
        options: {
          ...startOptions,
          ...(startOptions.workflowId ? { workflowId: `${scope}:${startOptions.workflowId}` } : {}),
          ...appWorkflowAuthority(context),
        } satisfies BrokerWorkflowStartOptions,
      };
    };

    return Object.freeze({
      register: <TParams = unknown, TResult = unknown>(
        action: string,
        handler: AppActionHandler<TParams, TResult>,
        metadata?: AppActionMetadata,
      ): void => {
        const qualifiedName = qualifyLocal(action);
        if (registration.actions.has(qualifiedName)) {
          throw new Error(`Action "${qualifiedName}" already registered`);
        }

        input.broker.register<TParams, TResult>(
          qualifiedName,
          (params, context) => {
            if (!context.app) {
              throw new Error(
                `App action "${qualifiedName}" requires trusted installation context`,
              );
            }
            if (context.app.appCode !== input.appCode) {
              throw new Error(
                `App action "${qualifiedName}" received context for "${context.app.appCode}"`,
              );
            }
            const app = context.app;
            if (isProtectedNotification(params)) {
              if (
                !input.manifest.capabilities.some(
                  (c) => c.key === "notifications" && c.operations.deliver === action,
                )
              ) {
                throw new Error("Protected notification must target the delivery action");
              }
              return deliverProtectedNotification(input.broker, app, params, (delivery) =>
                input.contextRunner.run(app, () => handler(delivery as TParams, context)),
              );
            }
            return input.contextRunner.run(app, () => handler(params, context));
          },
          metadata,
        );
        registration.actions.add(qualifiedName);
        if (metadata?.readOnly === true) {
          registration.readOnlyActions.add(qualifiedName);
        }
      },
      registerWorkflow: (name: string, workflow: AppWorkflow): void => {
        registerDurableContract("workflow", name, workflow);
      },
      registerSaga: (name: string, saga: AppSaga): void => {
        registerDurableContract("saga", name, saga);
      },
      call: <TResult = unknown, TParams = unknown>(
        qualifiedAction: string,
        params?: TParams,
      ): Promise<TResult> => {
        const context = currentContext();
        assertAppOutboundContractAllowed(input.manifest, qualifiedAction, context.grantedScopes);
        return input.broker.callAsApp<TResult, TParams>(qualifiedAction, params, context);
      },
      registerSchedule: (name: string, definition: AppScheduleDefinition): void => {
        qualifyLocal(name);
        const localName = name.trim();
        const workflow = qualifyLocal(definition.workflow);
        if (!registration.workflows.has(workflow)) {
          throw new KernelError(
            "APP_SCHEDULE_WORKFLOW_NOT_REGISTERED",
            "APP_SCHEDULE_WORKFLOW_NOT_REGISTERED",
          );
        }
        if (!Number.isSafeInteger(definition.intervalMs) || definition.intervalMs < 60_000) {
          throw new KernelError("APP_SCHEDULE_INTERVAL_INVALID", "APP_SCHEDULE_INTERVAL_INVALID");
        }
        if (registration.schedules.has(localName)) {
          throw new KernelError(
            "APP_SCHEDULE_ALREADY_REGISTERED",
            "APP_SCHEDULE_ALREADY_REGISTERED",
          );
        }
        registration.schedules.set(
          localName,
          Object.freeze({ ...definition, workflow: definition.workflow.trim() }),
        );
      },
      startWorkflow: <TParams = unknown>(
        name: string,
        params: TParams,
        idempotency: AppIdempotencyContext,
        options?: AppWorkflowStartOptions,
      ) => {
        const prepared = prepareWorkflow(name, params, idempotency, options);
        return input.broker.startWorkflow(
          prepared.qualifiedName,
          prepared.params,
          prepared.idempotency,
          prepared.options,
        );
      },
      runWorkflow: <TResult = unknown, TParams = unknown>(
        name: string,
        params: TParams,
        idempotency: AppIdempotencyContext,
        options?: AppWorkflowStartOptions,
      ): Promise<TResult> => {
        const prepared = prepareWorkflow(name, params, idempotency, options);
        return input.broker.runWorkflow<TResult>(
          prepared.qualifiedName,
          prepared.params,
          prepared.idempotency,
          prepared.options,
        );
      },
    } satisfies AppBroker);
  }

  async release(appCode: string, broker: ServiceBroker): Promise<void> {
    const registration = this.registrations.get(appCode);
    if (!registration) {
      return;
    }

    for (const workflow of registration.workflows) {
      broker.getWorkflowRegistry().deregister(workflow);
    }
    for (const action of registration.actions) {
      broker.deregister(action);
    }
    this.registrations.delete(appCode);
  }
}

function toDurableContextRef(context: Readonly<AppExecutionContext>): AppDurableContextRef {
  return Object.freeze({
    schemaVersion: 1,
    appCode: context.appCode,
    installationId: context.installationId,
    organizationId: context.organizationId,
    projectId: context.projectId,
    appVersion: context.appVersion,
    locale: context.locale,
    operationId: context.operationId,
    actor: context.actor,
    correlationId: context.correlationId,
  });
}

function durableCommandContext(
  value: unknown,
): { readonly locale: string; readonly requestId: string; readonly userId?: string } | undefined {
  if (!value || typeof value !== "object" || !("context" in value)) {
    return undefined;
  }
  const context = value.context;
  if (
    !context ||
    typeof context !== "object" ||
    !("locale" in context) ||
    typeof context.locale !== "string" ||
    !("requestId" in context) ||
    typeof context.requestId !== "string"
  ) {
    return undefined;
  }
  return {
    locale: context.locale,
    requestId: context.requestId,
    ...(context && "userId" in context && typeof context.userId === "string"
      ? { userId: context.userId }
      : {}),
  };
}

function scopeIdempotency(
  value: AppIdempotencyContext,
  context: AppExecutionContext,
  scope: string,
): IdempotencyContext {
  switch (value.source) {
    case "content":
    case "time-window":
      return {
        ...value,
        organizationId: context.organizationId,
        resourceId: `${scope}:${value.resourceId}`,
      };
    case "client":
      return {
        ...value,
        organizationId: context.organizationId,
        apiKeyId: context.installationId,
        clientKey: `${scope}:${value.clientKey}`,
      };
    case "workflow":
      return {
        ...value,
        organizationId: context.organizationId,
        callId: `${scope}:${value.callId ?? ""}`,
      };
  }
}

function platformWorkflowInput<T>(params: T, context: AppExecutionContext, contract: string): T {
  if (!params || typeof params !== "object" || Array.isArray(params)) {
    throw new AppOutboundAuthorizationError("Platform workflow requires an object DTO");
  }
  const record = params as Record<string, unknown>;
  for (const key of ["organizationId", "projectId", "installationId"] as const) {
    if (key in record && record[key] !== context[key]) {
      throw new AppOutboundAuthorizationError("App workflow scope mismatch");
    }
  }
  if (contract === "events.emit") {
    assertAppEventType(record.eventType);
  }
  const supplied = record.context;
  if (
    supplied !== undefined &&
    (!supplied || typeof supplied !== "object" || Array.isArray(supplied))
  ) {
    throw new AppOutboundAuthorizationError("Invalid platform workflow context");
  }
  const actor = context.actor;
  return {
    ...params,
    ...(supplied !== undefined || contract === "events.emit"
      ? {
          context: {
            ...supplied,
            organizationId: context.organizationId,
            projectId: context.projectId,
            userId: actor?.type === "USER" ? actor.id : undefined,
          },
        }
      : {}),
    ...(contract === "events.emit"
      ? {
          actor:
            actor?.type === "USER"
              ? { type: "user", id: actor.id }
              : { type: "service", id: context.appCode },
        }
      : {}),
  };
}

/** Apps publish only their own event types; platform events are published by their owners. */
export function assertAppEventType(eventType: unknown): void {
  if (typeof eventType !== "string" || eventType.trim().length === 0) {
    throw new AppOutboundAuthorizationError("App event requires an event type");
  }
  if (platformEventOwner(eventType)) {
    throw new AppOutboundAuthorizationError(`App cannot publish platform event ${eventType}`);
  }
}
