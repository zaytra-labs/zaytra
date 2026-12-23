import { randomUUID } from "node:crypto";
import type { OperatorCommand } from "../services/OperatorCommand.js";
import { IAM_AGGREGATE_MUTATIONS_QUEUE } from "../workflows/iamAggregateMutationQueue.js";
import { NotificationsApplicationAuthSmsProviderAvailability } from "../infrastructure/notifications/NotificationsApplicationAuthSmsProviderAvailability.js";
import { DurableAuthDelivery } from "../services/DurableAuthDelivery.js";
import { PlatformDeliveryAdapter } from "../infrastructure/notifications/PlatformDeliveryAdapter.js";
import { ApplicationDeliveryAdapter } from "../infrastructure/notifications/ApplicationDeliveryAdapter.js";
import { bootstrapPlatform, readPlatformSettings } from "../auth/platformBootstrap.js";
import { PlatformEmailVerification } from "../services/PlatformEmailVerification.js";
import {
  BrokerTransportError,
  consoleLogger,
  eventWorkflowContext,
  hashContent,
  Kernel as BaseKernel,
  type DatabaseClient,
  type DrizzleDataSource,
  type Logger,
  type ServiceBroker,
  type WorkflowExecutionContext,
  type WorkflowRegistry,
} from "@zaytra/service-runtime";
import { getServiceConfig, buildDbUrl, isSandbox } from "@zaytra/service-config";
import type { IamKernelServices, IamAccountScriptContext } from "./types.js";
import { Repository } from "../repositories/Repository.js";
import { BaseScript } from "./BaseScript.js";
import { createDatabase, type Database } from "../infrastructure/db/database.js";
import { AuthRealmFactory } from "../auth/AuthRealmFactory.js";
import {
  ApplicationAuthKeyring,
  EnvironmentApplicationAuthRootKeyProvider,
  type ApplicationAuthRootKeyProvider,
} from "../services/ApplicationAuthKeyring.js";
import { ApplicationAuthSecretService } from "../services/ApplicationAuthSecretService.js";
import { ApplicationAuthProvisioningService } from "../services/ApplicationAuthProvisioningService.js";
import { ApplicationAuthSecretRotationService } from "../services/ApplicationAuthSecretRotationService.js";
import {
  ApplicationAuthRateLimiter,
  type ApplicationAuthRateLimitPort,
} from "../services/ApplicationAuthRateLimiter.js";
import {
  ApplicationAuthAuditService,
  type ApplicationAuthAuditPort,
} from "../services/ApplicationAuthAuditService.js";
import { ApplicationTokenValidationService } from "../services/ApplicationTokenValidationService.js";
import { ApplicationOAuthClientManagementService } from "../services/ApplicationOAuthClientManagementService.js";
import { OAuthClientSecretCodec } from "../services/OAuthClientSecretCodec.js";
import type { ApplicationAuthAdminAuditPort } from "../services/ApplicationAuthAdminAuditPort.js";
import { ApplicationAuthAdminManagementService } from "../services/ApplicationAuthAdminManagementService.js";
import {
  unavailableApplicationAuthProviderValidationPort,
  type ApplicationAuthProviderValidationPort,
} from "../services/ApplicationAuthProviderValidationPort.js";
import { AuthProvider } from "./Authorizable.js";
import {
  ApplicationAuthLiveStateInvalidationBus,
  createApplicationAuthLiveStateInvalidationEvent,
  type ApplicationAuthLiveStateInvalidationPort,
} from "../events/application-auth/index.js";
import { PostgresApplicationAuthLiveStateInvalidation } from "../infrastructure/db/PostgresApplicationAuthLiveStateInvalidation.js";
import {
  parseApplicationUserFact,
  type ApplicationUserFact,
  type ApplicationUserFactName,
  type ApplicationUserLifecyclePort,
} from "../services/ApplicationUserLifecyclePort.js";
import { getContextSafe, runWithContext } from "../context/index.js";
import { Loader } from "../loaders/Loader.js";

/**
 * Extended kernel for IAM microservice (singleton)
 */
export class Kernel extends BaseKernel<IamKernelServices> {
  private static instance: Kernel | null = null;

  public repository!: Repository;
  public workflow!: WorkflowRegistry;
  public db!: Database;
  public authDelivery!: DurableAuthDelivery;
  public applicationUserLifecycle!: ApplicationUserLifecyclePort;
  public platformEmailVerification!: PlatformEmailVerification;
  public authRealms!: AuthRealmFactory;
  public applicationAuthKeyring!: ApplicationAuthKeyring;
  public applicationAuthSecrets!: ApplicationAuthSecretService;
  public applicationAuthProvisioning!: ApplicationAuthProvisioningService;
  public applicationAuthSecretRotation!: ApplicationAuthSecretRotationService;
  public applicationAuthRateLimiter!: ApplicationAuthRateLimiter;
  public applicationAuthAudit!: ApplicationAuthAuditService;
  public applicationAuthAdminAudit!: ApplicationAuthAdminAuditPort;
  public applicationOAuthClientManagement!: ApplicationOAuthClientManagementService;
  public applicationAuthAdminManagement!: ApplicationAuthAdminManagementService;
  public applicationTokenValidation!: ApplicationTokenValidationService;
  public applicationAuthLiveStateInvalidation!: ApplicationAuthLiveStateInvalidationBus;
  public applicationAuthPublicBaseUrl!: string;

  private constructor(
    broker: ServiceBroker,
    logger: Logger,
    repository: Repository,
    workflow: WorkflowRegistry,
    db: Database,
    authRealms: AuthRealmFactory,
    applicationAuthKeyring: ApplicationAuthKeyring,
    applicationAuthSecrets: ApplicationAuthSecretService,
    applicationAuthProvisioning: ApplicationAuthProvisioningService,
    applicationAuthSecretRotation: ApplicationAuthSecretRotationService,
    applicationAuthRateLimiter: ApplicationAuthRateLimiter,
    applicationAuthAudit: ApplicationAuthAuditService,
    applicationAuthAdminAudit: ApplicationAuthAdminAuditPort,
    applicationAuthAdminManagement: ApplicationAuthAdminManagementService,
    applicationOAuthClientManagement: ApplicationOAuthClientManagementService,
    applicationTokenValidation: ApplicationTokenValidationService,
    applicationAuthLiveStateInvalidation: ApplicationAuthLiveStateInvalidationBus,
    applicationAuthPublicBaseUrl: string,
  ) {
    super(broker, logger, {
      repository,
      workflow,
      applicationAuthAdminManagement,
      applicationOAuthClientManagement,
      applicationTokenValidation,
    });
    this.repository = repository;
    this.workflow = workflow;
    this.db = db;
    this.authRealms = authRealms;
    this.applicationAuthKeyring = applicationAuthKeyring;
    this.applicationAuthSecrets = applicationAuthSecrets;
    this.applicationAuthProvisioning = applicationAuthProvisioning;
    this.applicationAuthSecretRotation = applicationAuthSecretRotation;
    this.applicationAuthRateLimiter = applicationAuthRateLimiter;
    this.applicationAuthAudit = applicationAuthAudit;
    this.applicationAuthAdminAudit = applicationAuthAdminAudit;
    this.applicationAuthAdminManagement = applicationAuthAdminManagement;
    this.applicationOAuthClientManagement = applicationOAuthClientManagement;
    this.applicationTokenValidation = applicationTokenValidation;
    this.applicationAuthLiveStateInvalidation = applicationAuthLiveStateInvalidation;
    this.applicationAuthPublicBaseUrl = applicationAuthPublicBaseUrl;
  }

  static async create(
    broker: ServiceBroker,
    workflow: WorkflowRegistry,
    dbClient: DatabaseClient,
    dataSource: DrizzleDataSource,
    options: {
      applicationAuthRootKeys?: ApplicationAuthRootKeyProvider;
      applicationAuthRateLimit?: ApplicationAuthRateLimitPort;
      applicationAuthAudit: ApplicationAuthAuditPort;
      applicationAuthAdminAudit: ApplicationAuthAdminAuditPort;
      applicationAuthProviderValidation?: ApplicationAuthProviderValidationPort;
      applicationOAuthClientAllowedMobileSchemes?: readonly string[];
      applicationAuthLiveStateInvalidation?: ApplicationAuthLiveStateInvalidationPort;
      applicationAuthPublicBaseUrl?: string;
    },
  ): Promise<Kernel> {
    if (this.instance) {
      return this.instance;
    }

    // Load database configuration from zaytra.yml
    const { service, global } = getServiceConfig("iam");
    if (!service.db) {
      throw new Error("Database configuration is required for IAM service in zaytra.yml");
    }
    const databaseUrl = buildDbUrl(service.db);

    const db = createDatabase(dbClient);
    if (!options.applicationAuthAudit || !options.applicationAuthAdminAudit) {
      throw new Error("IAM requires the Audit service");
    }
    const platform = readPlatformSettings(process.env);
    const smtp = PlatformDeliveryAdapter.fromEnvironment(process.env, isSandbox(global));
    if (platform.verificationRequired) {
      if (!smtp) {
        throw new Error("Mandatory platform verification requires system SMTP");
      }
      await smtp.assertReady();
    }
    const applicationAuthKeyring = new ApplicationAuthKeyring(
      options.applicationAuthRootKeys ??
        EnvironmentApplicationAuthRootKeyProvider.fromEnvironment(process.env),
    );
    const applicationAuthSecrets = new ApplicationAuthSecretService(applicationAuthKeyring);
    const applicationAuthPublicBaseUrl =
      options.applicationAuthPublicBaseUrl ?? process.env.IAM_PUBLIC_BASE_URL;
    if (!applicationAuthPublicBaseUrl) {
      throw new Error("IAM public base URL is required for token validation");
    }
    const platformRealmId = await bootstrapPlatform(
      db,
      platform,
      applicationAuthKeyring.activeVersion,
    );
    const applicationAuthLiveStateInvalidation = new ApplicationAuthLiveStateInvalidationBus(
      options.applicationAuthLiveStateInvalidation ??
        new PostgresApplicationAuthLiveStateInvalidation(databaseUrl),
      (_error, stage) =>
        consoleLogger.error({ stage }, "Application auth live-state invalidation failed"),
    );
    await applicationAuthLiveStateInvalidation.start();
    const delivery = new DurableAuthDelivery(
      db,
      applicationAuthKeyring,
      smtp,
      new ApplicationDeliveryAdapter(broker, () => repository),
      consoleLogger,
    );
    const verification = new PlatformEmailVerification(
      db,
      platform.verificationRequired,
      smtp ? delivery : undefined,
    );
    const repository: Repository = await Repository.create({
      db,
      dbosDataSource: dataSource,
      databaseUrl,
      applicationAuthKeyring,
      applicationAuthLiveStateInvalidation,
    });
    await repository.applicationAuthConfiguration.assertKeyringReady();
    const applicationTokenValidation = new ApplicationTokenValidationService(
      repository.applicationTokenValidation,
      applicationAuthLiveStateInvalidation,
      applicationAuthPublicBaseUrl,
      platformRealmId,
    );
    const startApplicationUserEvent = async <K extends ApplicationUserFactName>(
      workflowName: K,
      input: ApplicationUserFact<K>,
    ): Promise<void> => {
      try {
        // The identity is derived from the canonical fact, not from the caller's field order.
        const fact = parseApplicationUserFact(workflowName, input);
        await broker.startWorkflow(
          `iam.${workflowName}`,
          fact,
          {
            source: "content",
            resourceId: `${fact.applicationId}:${fact.applicationUserId}`,
            operation: workflowName,
            contentHash: hashContent(fact),
          },
          { workflowContext: eventWorkflowContext(fact.organizationId) },
        );
      } catch (error) {
        consoleLogger.error(
          {
            workflowName,
            applicationId: input.applicationId,
            applicationUserId: input.applicationUserId,
            error,
          },
          "Application user lifecycle workflow could not be started",
        );
      }
    };
    const applicationUserLifecycle: ApplicationUserLifecyclePort = {
      async registrationCompleted(input) {
        if (getContextSafe()?.deferredApplicationAdminSideEffects) {
          return;
        }
        await broker.runWorkflow(
          "iam.applicationRegistrationCompleted",
          input,
          {
            source: "content",
            resourceId: `${input.applicationId}:${input.applicationUserId}`,
            operation: "applicationRegistrationCompleted",
            contentHash: hashContent(input),
          },
          { workflowContext: eventWorkflowContext(input.organizationId) },
        );
      },
      provisioningRequired(input) {
        if (getContextSafe()?.deferredApplicationAdminSideEffects) {
          return Promise.resolve();
        }
        return startApplicationUserEvent("applicationUserCreatedEvent", input);
      },
      projectionChanged(input) {
        if (getContextSafe()?.deferredApplicationAdminSideEffects) {
          return Promise.resolve();
        }
        return startApplicationUserEvent("applicationUserUpdatedEvent", input);
      },
      statusChanged(input) {
        const deferred = getContextSafe()?.deferredApplicationAdminSideEffects;
        if (deferred) {
          deferred.statusChanges.push(input);
          return Promise.resolve();
        }
        return startApplicationUserEvent("applicationUserStatusChangedEvent", input);
      },
    };
    const authRealms = new AuthRealmFactory({
      db,
      keyring: applicationAuthKeyring,
      secrets: applicationAuthSecrets,
      configurations: repository.applicationAuthConfiguration,
      platformVerification: verification,
      delivery,
      liveStateInvalidation: applicationAuthLiveStateInvalidation,
      applicationUserLifecycle,
      publicBaseUrl: applicationAuthPublicBaseUrl,
    });
    await authRealms.resolve({ kind: "platform" });
    const applicationAuthProvisioning = new ApplicationAuthProvisioningService(
      repository.applicationAuthConfiguration,
    );
    const applicationAuthSecretRotation = new ApplicationAuthSecretRotationService(
      repository.applicationAuthConfiguration,
      {
        invalidate(applicationId) {
          return applicationAuthLiveStateInvalidation.publishRequired(
            createApplicationAuthLiveStateInvalidationEvent({
              kind: "application",
              applicationId,
            }),
          );
        },
      },
    );
    const applicationAuthRateLimiter = new ApplicationAuthRateLimiter(
      options.applicationAuthRateLimit,
    );
    const applicationAuthAudit = new ApplicationAuthAuditService(
      applicationAuthSecrets,
      consoleLogger,
      options.applicationAuthAudit,
    );
    const applicationAuthAdminAudit: ApplicationAuthAdminAuditPort = {
      async append(record) {
        // A DBOS step may only do database work. The workflow sends the
        // committed result or the group rejection from a separate durable step.
        const deferred = getContextSafe()?.deferredApplicationAdminSideEffects;
        if (deferred) {
          if (record.outcome === "success") {
            deferred.appliedDiff = record.safeDiff;
          }
          return;
        }
        await options.applicationAuthAdminAudit.append(record);
      },
    };
    const applicationOAuthClientManagement = new ApplicationOAuthClientManagementService(
      repository.applicationOAuthClient,
      repository.txManager,
      new AuthProvider(),
      applicationAuthAdminAudit,
      {
        invalidate(applicationId, clientId) {
          const deferred = getContextSafe()?.deferredApplicationAdminSideEffects;
          if (deferred) {
            deferred.invalidations.push({ kind: "client", applicationId, clientId });
            return Promise.resolve();
          }
          return applicationAuthLiveStateInvalidation.publishRequired(
            createApplicationAuthLiveStateInvalidationEvent({
              kind: "client",
              applicationId,
              clientId,
            }),
          );
        },
      },
      new OAuthClientSecretCodec(),
      {
        allowedMobileSchemes: options.applicationOAuthClientAllowedMobileSchemes,
      },
    );
    const applicationAuthAdminManagement = new ApplicationAuthAdminManagementService(
      repository.applicationAuthAdminMutation,
      repository.applicationUser,
      repository.txManager,
      new AuthProvider(),
      applicationAuthAdminAudit,
      options.applicationAuthProviderValidation ?? unavailableApplicationAuthProviderValidationPort,
      new NotificationsApplicationAuthSmsProviderAvailability(broker, repository),
      {
        invalidateApplication(applicationId) {
          const deferred = getContextSafe()?.deferredApplicationAdminSideEffects;
          if (deferred) {
            deferred.invalidations.push({ kind: "application", applicationId });
            return Promise.resolve();
          }
          return applicationAuthLiveStateInvalidation.publishRequired(
            createApplicationAuthLiveStateInvalidationEvent({
              kind: "application",
              applicationId,
            }),
          );
        },
        invalidateUser(applicationId, userId) {
          const deferred = getContextSafe()?.deferredApplicationAdminSideEffects;
          if (deferred) {
            deferred.invalidations.push({ kind: "user", applicationId, userId });
            return Promise.resolve();
          }
          return applicationAuthLiveStateInvalidation.publishRequired(
            createApplicationAuthLiveStateInvalidationEvent({
              kind: "user",
              applicationId,
              userId,
            }),
          );
        },
      },
      { applicationUserLifecycle },
    );

    this.instance = new Kernel(
      broker,
      consoleLogger,
      repository,
      workflow,
      db,
      authRealms,
      applicationAuthKeyring,
      applicationAuthSecrets,
      applicationAuthProvisioning,
      applicationAuthSecretRotation,
      applicationAuthRateLimiter,
      applicationAuthAudit,
      options.applicationAuthAdminAudit,
      applicationAuthAdminManagement,
      applicationOAuthClientManagement,
      applicationTokenValidation,
      applicationAuthLiveStateInvalidation,
      applicationAuthPublicBaseUrl,
    );
    this.instance.authDelivery = delivery;
    this.instance.applicationUserLifecycle = applicationUserLifecycle;
    this.instance.platformEmailVerification = verification;
    return this.instance;
  }

  runOperatorSetup(
    input: { digest: string; userId: string; operatorId: string } | { invitationId: string },
    authorization?: Extract<WorkflowExecutionContext["authorization"], { kind: "account" }>,
  ) {
    const instanceId = this.workflow.instanceId;
    const operation = "invitationId" in input ? "operatorInvitationAccept" : "operatorBootstrap";
    return this.services.broker.runWorkflow<boolean, typeof input>(
      "iam." + operation,
      input,
      { source: "content", operation, resourceId: randomUUID(), content: input },
      {
        workflowContext: {
          callerService: "iam",
          scope: { kind: "instance", instanceId },
          ...(authorization ? { authorization } : {}),
        },
        queueName: IAM_AGGREGATE_MUTATIONS_QUEUE,
        enqueueOptions: { queuePartitionKey: instanceId + ":operators" },
      },
    );
  }

  runOperatorCommand(
    authorization: Extract<WorkflowExecutionContext["authorization"], { kind: "operator" }>,
    command: OperatorCommand,
  ) {
    const instanceId = this.workflow.instanceId;
    return this.services.broker.runWorkflow<boolean, OperatorCommand>(
      "iam.operatorCommand",
      command,
      {
        source: "content",
        operation: "operatorCommand",
        resourceId: randomUUID(),
        content: command,
      },
      {
        workflowContext: {
          callerService: "iam",
          scope: { kind: "instance", instanceId },
          authorization,
        },
        queueName: IAM_AGGREGATE_MUTATIONS_QUEUE,
        enqueueOptions: { queuePartitionKey: instanceId + ":operators" },
      },
    );
  }

  async recordPlatformAction(input: {
    actionId: string;
    actorId: string;
    role: string;
    roleEpoch: number;
    action: "operators.list" | "operators.invite" | "organizations.list" | "operators.accessDenied";
    target: string;
    reason: string;
    result: "ALLOWED" | "DENIED";
  }) {
    const record = async () => {
      const receipt = await this.services.broker.call<{ actionId: string }>(
        "audit.recordPlatformAction",
        input,
      );
      if (receipt.actionId !== input.actionId) {
        throw new Error("Missing audit receipt");
      }
    };
    // A transport failure can follow a committed write. Reuse the same action ID.
    try {
      await record();
    } catch (error) {
      if (!(error instanceof BrokerTransportError)) {
        throw error;
      }
      await record();
    }
  }

  dispatchAuthDeliveries() {
    return this.authDelivery.dispatch(this.services.broker);
  }

  static getInstance(): Kernel {
    if (!this.instance) {
      throw new Error("Kernel not initialized. Call Kernel.create(broker) first.");
    }
    return this.instance;
  }

  static isInitialized(): boolean {
    return this.instance !== null;
  }

  async close(): Promise<void> {
    this.authRealms.close();
    await this.applicationAuthLiveStateInvalidation.close();
    Kernel.instance = null;
  }

  /**
   * Execute a class-based script.
   * Use @Transactional() decorator on execute() method for transaction support.
   */
  async runScript<TParams, TResult>(
    ScriptClass: new (services: IamKernelServices) => BaseScript<TParams, TResult>,
    params: TParams,
    context?: IamAccountScriptContext,
  ): Promise<TResult> {
    const script = new ScriptClass(this.services);
    if (context && !getContextSafe()) {
      return runWithContext(this.buildWorkflowServiceContext(context), () =>
        this.observeScript(ScriptClass, context ?? {}, () => script.run(params)),
      );
    }
    return this.observeScript(ScriptClass, context ?? {}, () => script.run(params));
  }

  runWithWorkflowContext<T>(
    context: IamAccountScriptContext,
    work: () => Promise<T>,
    workflowContext?: WorkflowExecutionContext,
    options?: { readonly deferApplicationAdminSideEffects?: boolean },
  ): Promise<T> {
    return runWithContext(
      this.buildWorkflowServiceContext(context, workflowContext, options),
      work,
    );
  }

  private buildWorkflowServiceContext(
    context: IamAccountScriptContext,
    workflowContext?: WorkflowExecutionContext,
    options?: { readonly deferApplicationAdminSideEffects?: boolean },
  ) {
    const auth = workflowContext?.authorization;
    if (workflowContext && (!auth || auth.mode !== "TENANT" || auth.subject !== context.userId)) {
      throw new Error("IAM script actor does not match workflow authorization");
    }
    const scope = workflowContext?.scope;
    return {
      requestId: context.requestId,
      requestTimestamp: context.requestTimestamp,
      kernel: this,
      currentUser: {
        data: null,
        id: auth?.subject ?? context.userId,
        sessionId: auth?.sessionId ?? null,
      },
      loaders: new Loader(
        this.repository,
        scope?.kind === "organization" ? scope.organizationId : undefined,
      ),
      requestHeaders: {},
      ...(workflowContext?.authorization
        ? {
            workflowAuthorization: workflowContext.authorization,
            workflowExecution: workflowContext,
          }
        : {}),
      ...(options?.deferApplicationAdminSideEffects
        ? {
            deferredApplicationAdminSideEffects: {
              invalidations: [],
              statusChanges: [],
            },
          }
        : {}),
    };
  }
}

export { BaseScript } from "./BaseScript.js";
export { type UserError } from "@zaytra/service-runtime";
export { KernelError } from "./types.js";
export type {
  IamKernelServices,
  ScriptContext,
  IamRunScriptContext,
  TransactionScript,
  UsersKernelServices,
} from "./types.js";
