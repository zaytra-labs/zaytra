import { AppInstallationReceiverTokenStore } from "../control-plane/AppInstallationReceiverTokenStore.js";
import { Inject, Injectable } from "@nestjs/common";
import {
  InjectBroker,
  type DurableWorkflowContext,
  type ServiceBroker,
} from "@zaytra/service-runtime";
import { AppInstallationSecretStore } from "../control-plane/AppInstallationSecretStore.js";
import { AppInstallationStore } from "../control-plane/AppInstallationStore.js";
import { Repository } from "../repositories/Repository.js";
import { AppRuntimeRegistry } from "../runtime/AppRuntimeRegistry.js";
import { AppsRuntimeRouter } from "../runtime/AppsRuntimeRouter.js";
import { AppCapabilityContracts } from "../runtime/AppCapabilityContracts.js";
import { runWithContext, ServiceContext } from "../context/index.js";
import { Loader } from "../loaders/Loader.js";

export interface AppsWorkflowServices {
  readonly receiverTokens: AppInstallationReceiverTokenStore;
  readonly repository: Repository;
  readonly installations: AppInstallationStore;
  readonly secrets: AppInstallationSecretStore;
  readonly runtimes: AppRuntimeRegistry;
  readonly router: AppsRuntimeRouter;
  readonly contracts: AppCapabilityContracts;
}

export interface AppsWorkflowScript<TParams, TResult> {
  run(params: TParams, context: DurableWorkflowContext): Promise<TResult>;
}

type AppsWorkflowScriptConstructor<TParams, TResult> = new (
  services: AppsWorkflowServices,
) => AppsWorkflowScript<TParams, TResult>;

@Injectable()
export class AppsWorkflowKernel {
  readonly services: AppsWorkflowServices;

  constructor(
    @Inject(Repository) readonly repository: Repository,
    @Inject(AppInstallationStore) installations: AppInstallationStore,
    @Inject(AppInstallationSecretStore) secrets: AppInstallationSecretStore,
    @Inject(AppInstallationReceiverTokenStore) receiverTokens: AppInstallationReceiverTokenStore,
    @Inject(AppRuntimeRegistry) runtimes: AppRuntimeRegistry,
    @Inject(AppsRuntimeRouter) router: AppsRuntimeRouter,
    @Inject(AppCapabilityContracts) contracts: AppCapabilityContracts,
    @InjectBroker("apps") private readonly broker: ServiceBroker,
  ) {
    this.services = Object.freeze({
      repository,
      installations,
      secrets,
      receiverTokens,
      runtimes,
      router,
      contracts,
    });
  }

  runScript<TParams, TResult>(
    Script: AppsWorkflowScriptConstructor<TParams, TResult>,
    params: TParams,
    context: DurableWorkflowContext,
  ): Promise<TResult> {
    const script = new Script(this.services);
    return runWithContext(this.buildServiceContext(context), () => script.run(params, context));
  }

  private buildServiceContext(context: DurableWorkflowContext): ServiceContext {
    return new ServiceContext({
      requestId: context.requestId,
      requestTimestamp: 0,
      broker: this.broker,
      repository: this.repository,
      installations: this.services.installations,
      secrets: this.services.secrets,
      runtimes: this.services.runtimes,
      loaders: new Loader(this.repository),
      project: {
        id: context.projectId,
        name: context.projectId,
        displayName: context.projectId,
        organizationId: context.organizationId,
        timezone: "UTC",
        email: null,
        defaultLocale: context.locale,
        locales: [context.locale],
      },
      user: context.userId ? { id: context.userId, name: "workflow-user" } : undefined,
    });
  }
}
