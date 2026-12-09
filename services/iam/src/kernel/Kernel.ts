import { observeAsyncClient } from "@zaytra/service-runtime";
import { Kernel as BaseKernel, consoleLogger, hashContent } from "@zaytra/service-runtime";
import type {
  ServiceBroker,
  Logger,
  DatabaseClient,
  DrizzleDataSource,
  WorkflowExecutionContext,
} from "@zaytra/service-runtime";
import type { WorkflowRegistry } from "@zaytra/service-runtime";
import { getServiceConfig, buildDbUrl } from "@zaytra/service-config";
import type { IamKernelServices, IamRunScriptContext } from "./types.js";
import { Repository } from "../repositories/Repository.js";
import { BaseScript } from "./BaseScript.js";
import { NameResolver } from "../cache/index.js";
import { createDatabase, type Database } from "../infrastructure/db/database.js";
import { createAuth, type Auth } from "../auth/auth.js";
import { ApplicationAuthFactory } from "../auth/ApplicationAuthFactory.js";
import {
  ApplicationAuthKeyring,
  EnvironmentApplicationAuthRootKeyProvider,
  type ApplicationAuthRootKeyProvider,
} from "../services/ApplicationAuthKeyring.js";
import { ApplicationAuthSecretService } from "../services/ApplicationAuthSecretService.js";
import { ApplicationAuthProvisioningService } from "../services/ApplicationAuthProvisioningService.js";
import { ApplicationAuthSecretRotationService } from "../services/ApplicationAuthSecretRotationService.js";
import type { ApplicationAuthEmailDeliveryPort } from "../services/ApplicationAuthEmailDeliveryPort.js";
import type { ApplicationAuthSmsDeliveryPort } from "../services/ApplicationAuthSmsDeliveryPort.js";
import {
  ApplicationAuthRateLimiter,
  type ApplicationAuthRateLimitPort,
} from "../services/ApplicationAuthRateLimiter.js";
import {
  ApplicationAuthAuditService,
  type ApplicationAuthAuditPort,
} from "../services/ApplicationAuthAuditService.js";
import { ApplicationTokenValidationService } from "../services/ApplicationTokenValidationService.js";
import {
  ApplicationOAuthClientManagementService,
  type ApplicationOAuthClientFirstPartyPolicy,
} from "../services/ApplicationOAuthClientManagementService.js";
import { OAuthClientSecretCodec } from "../services/OAuthClientSecretCodec.js";
import type { ApplicationAuthAdminAuditPort } from "../services/ApplicationAuthAdminAuditPort.js";
import { ApplicationAuthAdminManagementService } from "../services/ApplicationAuthAdminManagementService.js";
import { LocalApplicationAuthAdminAuditAdapter } from "../infrastructure/audit/LocalApplicationAuthAdminAuditAdapter.js";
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
import { NotificationsApplicationAuthEmailDelivery } from "../infrastructure/notifications/NotificationsApplicationAuthEmailDelivery.js";
import { E2eApplicationAuthEmailDelivery } from "../infrastructure/e2e/E2eApplicationAuthEmailDelivery.js";
import { PostgresApplicationAuthLiveStateInvalidation } from "../infrastructure/db/PostgresApplicationAuthLiveStateInvalidation.js";
import { NotificationsApplicationAuthSmsDelivery } from "../infrastructure/notifications/NotificationsApplicationAuthSmsDelivery.js";
import type { ApplicationUserLifecyclePort } from "../services/ApplicationUserLifecyclePort.js";
import type { ApplicationAuthSmsProviderAvailabilityPort } from "../services/ApplicationAuthSmsProviderAvailabilityPort.js";
import { NotificationsApplicationAuthSmsProviderAvailability } from "../infrastructure/notifications/NotificationsApplicationAuthSmsProviderAvailability.js";
import { getContextSafe, runWithContext } from "../context/index.js";
import { Loader } from "../loaders/Loader.js";

/**
 * Extended kernel for IAM microservice (singleton)
 */
export class Kernel extends BaseKernel<IamKernelServices> {
  private static instance: Kernel | null = null;

  public repository!: Repository;
  public nameResolver!: NameResolver;
  public workflow!: WorkflowRegistry;
  public db!: Database;
  public auth!: Auth;
  public applicationAuth!: ApplicationAuthFactory;
  public applicationAuthKeyring!: ApplicationAuthKeyring;
  public applicationAuthSecrets!: ApplicationAuthSecretService;
  public applicationAuthProvisioning!: ApplicationAuthProvisioningService;
  public applicationAuthSecretRotation!: ApplicationAuthSecretRotationService;
  public applicationAuthRateLimiter!: ApplicationAuthRateLimiter;
  public applicationAuthAudit!: ApplicationAuthAuditService;
  public applicationOAuthClientManagement!: ApplicationOAuthClientManagementService;
  public applicationAuthAdminManagement!: ApplicationAuthAdminManagementService;
  public applicationTokenValidation!: ApplicationTokenValidationService;
  public applicationAuthLiveStateInvalidation!: ApplicationAuthLiveStateInvalidationBus;
  public applicationAuthPublicBaseUrl!: string;
  public e2eApplicationAuthEmailDelivery: E2eApplicationAuthEmailDelivery | null = null;

  private constructor(
    broker: ServiceBroker,
    logger: Logger,
    repository: Repository,
    nameResolver: NameResolver,
    workflow: WorkflowRegistry,
    db: Database,
    auth: Auth,
    applicationAuth: ApplicationAuthFactory,
    applicationAuthKeyring: ApplicationAuthKeyring,
    applicationAuthSecrets: ApplicationAuthSecretService,
    applicationAuthProvisioning: ApplicationAuthProvisioningService,
    applicationAuthSecretRotation: ApplicationAuthSecretRotationService,
    applicationAuthRateLimiter: ApplicationAuthRateLimiter,
    applicationAuthAudit: ApplicationAuthAuditService,
    applicationAuthAdminManagement: ApplicationAuthAdminManagementService,
    applicationOAuthClientManagement: ApplicationOAuthClientManagementService,
    applicationTokenValidation: ApplicationTokenValidationService,
    applicationAuthLiveStateInvalidation: ApplicationAuthLiveStateInvalidationBus,
    applicationAuthPublicBaseUrl: string,
    e2eApplicationAuthEmailDelivery: E2eApplicationAuthEmailDelivery | null,
  ) {
    super(broker, logger, {
      repository,
      nameResolver,
      workflow,
      applicationAuthAdminManagement,
      applicationOAuthClientManagement,
    });
    this.repository = repository;
    this.nameResolver = nameResolver;
    this.workflow = workflow;
    this.db = db;
    this.auth = auth;
    this.applicationAuth = applicationAuth;
    this.applicationAuthKeyring = applicationAuthKeyring;
    this.applicationAuthSecrets = applicationAuthSecrets;
    this.applicationAuthProvisioning = applicationAuthProvisioning;
    this.applicationAuthSecretRotation = applicationAuthSecretRotation;
    this.applicationAuthRateLimiter = applicationAuthRateLimiter;
    this.applicationAuthAudit = applicationAuthAudit;
    this.applicationAuthAdminManagement = applicationAuthAdminManagement;
    this.applicationOAuthClientManagement = applicationOAuthClientManagement;
    this.applicationTokenValidation = applicationTokenValidation;
    this.applicationAuthLiveStateInvalidation = applicationAuthLiveStateInvalidation;
    this.applicationAuthPublicBaseUrl = applicationAuthPublicBaseUrl;
    this.e2eApplicationAuthEmailDelivery = e2eApplicationAuthEmailDelivery;
  }

  static async create(
    broker: ServiceBroker,
    workflow: WorkflowRegistry,
    dbClient: DatabaseClient,
    dataSource: DrizzleDataSource,
    options: {
      applicationAuthRootKeys?: ApplicationAuthRootKeyProvider;
      applicationAuthEmailDelivery?: ApplicationAuthEmailDeliveryPort;
      applicationAuthSmsDelivery?: ApplicationAuthSmsDeliveryPort;
      applicationAuthSmsProviderAvailability?: ApplicationAuthSmsProviderAvailabilityPort;
      applicationAuthRateLimit?: ApplicationAuthRateLimitPort;
      applicationAuthAudit?: ApplicationAuthAuditPort;
      applicationAuthAdminAudit?: ApplicationAuthAdminAuditPort;
      applicationAuthProviderValidation?: ApplicationAuthProviderValidationPort;
      applicationOAuthClientFirstPartyPolicy?: ApplicationOAuthClientFirstPartyPolicy;
      applicationOAuthClientAllowedMobileSchemes?: readonly string[];
      applicationAuthLiveStateInvalidation?: ApplicationAuthLiveStateInvalidationPort;
      applicationAuthPublicBaseUrl?: string;
    } = {},
  ): Promise<Kernel> {
    if (this.instance) {
      return this.instance;
    }

    // Load database configuration from zaytra.yml
    const { service } = getServiceConfig("iam");
    if (!service.db) {
      throw new Error("Database configuration is required for IAM service in zaytra.yml");
    }
    const databaseUrl = buildDbUrl(service.db);

    const db = createDatabase(dbClient);
    const auth = createAuth();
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
    const applicationAuthLiveStateInvalidation = new ApplicationAuthLiveStateInvalidationBus(
      options.applicationAuthLiveStateInvalidation ??
        new PostgresApplicationAuthLiveStateInvalidation(databaseUrl),
      () => consoleLogger.error({}, "Application auth live-state invalidation transport failed"),
    );
    await applicationAuthLiveStateInvalidation.start();
    const repository = await Repository.create({
      db,
      dbosDataSource: dataSource,
      auth,
      databaseUrl,
      applicationAuthKeyring,
      applicationAuthLiveStateInvalidation,
    });
    await repository.applicationAuthConfiguration.assertKeyringReady();
    const applicationTokenValidation = new ApplicationTokenValidationService(
      repository.applicationTokenValidation,
      applicationAuthLiveStateInvalidation,
      applicationAuthPublicBaseUrl,
      consoleLogger,
    );
    const notificationsApplicationAuthEmailDelivery = new NotificationsApplicationAuthEmailDelivery(
      broker,
      repository,
    );
    const e2eApplicationAuthEmailDelivery =
      process.env.IAM_E2E_PROVIDER_VALIDATION === "true"
        ? new E2eApplicationAuthEmailDelivery(repository, notificationsApplicationAuthEmailDelivery)
        : null;
    const applicationAuthEmailDelivery =
      options.applicationAuthEmailDelivery ??
      e2eApplicationAuthEmailDelivery ??
      notificationsApplicationAuthEmailDelivery;
    const applicationAuthSmsDelivery =
      options.applicationAuthSmsDelivery ??
      new NotificationsApplicationAuthSmsDelivery(broker, repository);
    const applicationAuthSmsProviderAvailability =
      options.applicationAuthSmsProviderAvailability ??
      new NotificationsApplicationAuthSmsProviderAvailability(broker, repository);
    const startApplicationUserEvent = async <
      TInput extends {
        applicationId: string;
        organizationId: string;
        applicationUserId: string;
      },
    >(
      workflowName: string,
      input: TInput,
    ): Promise<void> => {
      try {
        await broker.startWorkflow(`iam.${workflowName}`, input, {
          source: "content",
          resourceId: `${input.applicationId}:${input.applicationUserId}`,
          operation: workflowName,
          contentHash: hashContent(input),
        });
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
        if (getContextSafe()?.deferredApplicationAdminSideEffects) return;
        await broker.runWorkflow("iam.applicationRegistrationCompleted", input, {
          source: "content",
          resourceId: `${input.applicationId}:${input.applicationUserId}`,
          operation: "applicationRegistrationCompleted",
          contentHash: hashContent(input),
        });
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
      deleted(input) {
        if (getContextSafe()?.deferredApplicationAdminSideEffects) {
          return Promise.resolve();
        }
        return startApplicationUserEvent("applicationUserDeletedEvent", input);
      },
    };
    const applicationAuth = new ApplicationAuthFactory(
      applicationAuthKeyring,
      applicationAuthSecrets,
      repository.applicationAuthConfiguration,
      {
        emailDelivery: applicationAuthEmailDelivery,
        smsDelivery: applicationAuthSmsDelivery,
        liveStateInvalidation: applicationAuthLiveStateInvalidation,
        applicationUserLifecycle,
        publicBaseUrl: applicationAuthPublicBaseUrl,
      },
    );
    const applicationAuthProvisioning = new ApplicationAuthProvisioningService(
      repository.applicationAuthConfiguration,
    );
    const applicationAuthSecretRotation = new ApplicationAuthSecretRotationService(
      repository.applicationAuthConfiguration,
      {
        invalidate(applicationId) {
          applicationAuth.invalidate(applicationId);
          void applicationAuthLiveStateInvalidation.publish(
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
    const applicationAuthAdminAudit =
      options.applicationAuthAdminAudit ??
      new LocalApplicationAuthAdminAuditAdapter(repository.applicationAuthAdminAudit);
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
          applicationAuth.invalidate(applicationId);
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
        firstPartyPolicy: options.applicationOAuthClientFirstPartyPolicy,
      },
    );
    const applicationAuthAdminManagement = new ApplicationAuthAdminManagementService(
      repository.applicationAuthAdminMutation,
      repository.applicationUser,
      repository.txManager,
      new AuthProvider(),
      applicationAuthAdminAudit,
      options.applicationAuthProviderValidation ?? unavailableApplicationAuthProviderValidationPort,
      applicationAuthSmsProviderAvailability,
      {
        invalidateApplication(applicationId) {
          const deferred = getContextSafe()?.deferredApplicationAdminSideEffects;
          if (deferred) {
            deferred.invalidations.push({ kind: "application", applicationId });
            return Promise.resolve();
          }
          applicationAuth.invalidate(applicationId);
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
          applicationAuth.invalidate(applicationId);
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

    const nameResolver = new NameResolver();

    this.instance = new Kernel(
      broker,
      consoleLogger,
      repository,
      nameResolver,
      workflow,
      db,
      auth,
      applicationAuth,
      applicationAuthKeyring,
      applicationAuthSecrets,
      applicationAuthProvisioning,
      applicationAuthSecretRotation,
      applicationAuthRateLimiter,
      applicationAuthAudit,
      applicationAuthAdminManagement,
      applicationOAuthClientManagement,
      applicationTokenValidation,
      applicationAuthLiveStateInvalidation,
      applicationAuthPublicBaseUrl,
      e2eApplicationAuthEmailDelivery,
    );
    return this.instance;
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
    this.applicationAuth.clear();
    this.applicationTokenValidation.close();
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
    context?: IamRunScriptContext,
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
    context: IamRunScriptContext,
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
    context: IamRunScriptContext,
    workflowContext?: WorkflowExecutionContext,
    options?: { readonly deferApplicationAdminSideEffects?: boolean },
  ) {
    return {
      requestId: context.requestId,
      requestTimestamp: context.requestTimestamp,
      kernel: this,
      currentUser: {
        data: null,
        id: context.userId,
        sessionId: null,
      },
      loaders: new Loader(this.repository),
      requestHeaders: {},
      ...(workflowContext?.authorization
        ? { workflowAuthorization: workflowContext.authorization }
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
