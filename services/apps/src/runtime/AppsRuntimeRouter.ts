import { Inject, Injectable } from "@nestjs/common";
import type {
  AppDurableContextRef,
  AppInstallationContextProvider,
  AppInvocationContextRef,
  AppWorkflowInvocation,
  AppIdempotencyContext,
  AppWorkflowStartOptions,
} from "@zaytra/app-sdk";
import {
  InjectBroker,
  type BrokerWorkflowStartOptions,
  type ServiceBroker,
} from "@zaytra/service-runtime";
import { AppRuntimeRegistry } from "./AppRuntimeRegistry.js";
import { APP_INSTALLATION_CONTEXT_PROVIDER } from "./AppInstallationContextProvider.js";
import {
  getExternallyRoutableActions,
  getExternallyRoutableWorkflows,
  restrictGrantedScopes,
} from "./AppManifestContracts.js";
import { AppRuntimeInvocationError } from "./AppRuntimeInvocationError.js";

export interface PreparedAppWorkflowInvocation {
  readonly workflowName: string;
  readonly invocation: AppWorkflowInvocation<unknown>;
  readonly idempotency: AppIdempotencyContext;
  readonly options?: AppWorkflowStartOptions;
}

@Injectable()
export class AppsRuntimeRouter {
  constructor(
    @InjectBroker("apps") private readonly broker: ServiceBroker,
    @Inject(AppRuntimeRegistry)
    private readonly registry: AppRuntimeRegistry,
    @Inject(APP_INSTALLATION_CONTEXT_PROVIDER)
    private readonly installations: AppInstallationContextProvider,
  ) {}

  async invoke<TResult = unknown, TInput = unknown>(
    appCode: string,
    action: string,
    input: TInput,
    contextRef: Readonly<AppInvocationContextRef>,
  ): Promise<TResult> {
    const runtime = this.registry.get(appCode);
    if (!runtime || runtime.status !== "READY") {
      throw new AppRuntimeInvocationError("APP_RUNTIME_UNAVAILABLE");
    }
    if (!contextRef.installationId) {
      throw new AppRuntimeInvocationError("APP_ROUTE_UNAVAILABLE");
    }

    const localAction = action.trim();
    if (!localAction || localAction.includes(".")) {
      throw new AppRuntimeInvocationError("APP_ROUTE_UNAVAILABLE");
    }
    if (!getExternallyRoutableActions(runtime.definition.manifest).has(localAction)) {
      throw new AppRuntimeInvocationError("APP_ROUTE_UNAVAILABLE");
    }
    const qualifiedAction = `apps.${appCode}.${localAction}`;
    const context = await (async () => {
      try {
        return await this.installations.resolve({
          appCode,
          installationId: contextRef.installationId,
          operationId: contextRef.operationId,
          servingPurpose: contextRef.servingPurpose,
        });
      } catch (error) {
        throw new AppRuntimeInvocationError("APP_ROUTE_UNAVAILABLE", error);
      }
    })();
    if (
      context.appCode !== appCode ||
      context.installationId !== contextRef.installationId ||
      !context.organizationId ||
      !context.projectId
    ) {
      throw new AppRuntimeInvocationError("APP_ROUTE_UNAVAILABLE");
    }

    return this.broker.callAsApp<TResult, TInput>(
      qualifiedAction,
      input,
      Object.freeze({
        ...context,
        actor: contextRef.actor ?? context.actor,
        correlationId: contextRef.correlationId ?? context.correlationId,
        grantedScopes: restrictGrantedScopes(runtime.definition.manifest, context.grantedScopes),
      }),
    );
  }

  async runWorkflow<TResult = unknown, TInput = unknown>(
    appCode: string,
    workflow: string,
    input: TInput,
    contextRef: Readonly<AppInvocationContextRef>,
    idempotency: AppIdempotencyContext,
    options?: AppWorkflowStartOptions,
  ): Promise<TResult> {
    const prepared = await this.prepareWorkflow(
      appCode,
      workflow,
      input,
      contextRef,
      idempotency,
      options,
    );
    return this.runPreparedWorkflow<TResult>(prepared);
  }

  async prepareWorkflow<TInput = unknown>(
    appCode: string,
    workflow: string,
    input: TInput,
    contextRef: Readonly<AppInvocationContextRef>,
    idempotency: AppIdempotencyContext,
    options?: AppWorkflowStartOptions,
  ): Promise<PreparedAppWorkflowInvocation> {
    const runtime = this.registry.get(appCode);
    if (!runtime || runtime.status !== "READY") {
      throw new Error(`App runtime "${appCode}" is not ready`);
    }
    if (!contextRef.installationId || !contextRef.operationId) {
      throw new Error("App lifecycle workflow requires installation and operation references");
    }
    const localWorkflow = workflow.trim();
    if (
      !localWorkflow ||
      localWorkflow.includes(".") ||
      !getExternallyRoutableWorkflows(runtime.definition.manifest).has(localWorkflow)
    ) {
      throw new Error(`App workflow "${localWorkflow}" is not declared as a lifecycle contract`);
    }

    const context = await this.resolveContext(appCode, contextRef);
    const durableContext: AppDurableContextRef = Object.freeze({
      schemaVersion: 1,
      appCode: context.appCode,
      installationId: context.installationId,
      organizationId: context.organizationId,
      projectId: context.projectId,
      appVersion: context.appVersion,
      operationId: context.operationId,
      actor: context.actor,
      correlationId: context.correlationId,
    });
    const invocation: AppWorkflowInvocation<TInput> = Object.freeze({
      context: durableContext,
      input,
    });
    return Object.freeze({
      workflowName: `apps.${appCode}.${localWorkflow}`,
      invocation,
      idempotency,
      options,
    });
  }

  runPreparedWorkflow<TResult = unknown>(
    prepared: PreparedAppWorkflowInvocation,
    parent?: import("@zaytra/service-runtime").WorkflowExecutionContext,
  ): Promise<TResult> {
    const options = prepared.options as BrokerWorkflowStartOptions | undefined;
    let scopedOptions: BrokerWorkflowStartOptions;
    if (parent) {
      scopedOptions = { ...options, workflowContext: parent };
    } else if (options?.adminContext) {
      scopedOptions = options;
    } else {
      scopedOptions = {
        ...options,
        workflowContext: {
          scope: {
            kind: "organization",
            organizationId: prepared.invocation.context.organizationId,
            projectId: prepared.invocation.context.projectId,
          },
        },
      };
    }
    return this.broker.runWorkflow<TResult, AppWorkflowInvocation<unknown>>(
      prepared.workflowName,
      prepared.invocation,
      prepared.idempotency,
      scopedOptions,
    );
  }

  private async resolveContext(appCode: string, contextRef: Readonly<AppInvocationContextRef>) {
    const context = await this.installations.resolve({
      appCode,
      installationId: contextRef.installationId,
      operationId: contextRef.operationId,
    });
    if (
      context.appCode !== appCode ||
      context.installationId !== contextRef.installationId ||
      !context.organizationId ||
      !context.projectId
    ) {
      throw new Error("Resolved App installation context is invalid");
    }
    return Object.freeze({
      ...context,
      correlationId: contextRef.correlationId ?? context.correlationId,
      grantedScopes: restrictGrantedScopes(
        this.registry.get(appCode)!.definition.manifest,
        context.grantedScopes,
      ),
    });
  }
}
