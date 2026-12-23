import type { WorkflowReadScope } from "./WorkflowAuthorization.js";
import { Logger, type OnApplicationBootstrap, type OnModuleDestroy } from "@nestjs/common";
import { resolveServiceRuntime, getRuntimeAssignment } from "@zaytra/service-config";
import type { ActionMetadata } from "./ActionRegistry.js";
import { BrokerHttpClient } from "./BrokerHttpClient.js";
import { BrokerManifestStore } from "./BrokerManifestStore.js";
import type {
  BrokerActionInvocation,
  BrokerRuntimeOptions,
  BrokerWorkflowInvocation,
} from "./BrokerRuntimeTypes.js";

export class BrokerRuntimeRouter implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(BrokerRuntimeRouter.name);
  private refreshTimer?: ReturnType<typeof setInterval>;

  constructor(
    private readonly options: BrokerRuntimeOptions,
    private readonly client: BrokerHttpClient,
    private readonly manifests: BrokerManifestStore,
  ) {}

  isLocal(operation: string): boolean {
    return this.resolve(operation).location === "local";
  }

  assertProvenance(kind: "events" | "apps"): void {
    if (!getRuntimeAssignment(this.options.config).provenance.includes(kind)) {
      throw new Error(`Runtime may not create ${kind} provenance`);
    }
  }

  createDeadline(): number {
    return Date.now() + (this.options.requestTimeoutMs ?? 30_000);
  }

  callAction<T>(invocation: BrokerActionInvocation): Promise<T> {
    const target = this.resolve(invocation.operation);
    return this.client.callAction<T>(target.brokerBaseUrl, invocation);
  }

  startWorkflow(
    invocation: BrokerWorkflowInvocation,
  ): Promise<{ workflowId: string; status: "started" }> {
    const target = this.resolve(invocation.operation);
    return this.client.startWorkflow(target.brokerBaseUrl, invocation);
  }

  getWorkflowResult<T>(
    operation: string,
    workflowId: string,
    deadline: number,
    scope: WorkflowReadScope,
  ): Promise<{ pending: true } | { pending: false; result: T }> {
    const target = this.resolve(operation);
    return this.client.getWorkflowResult(target.brokerBaseUrl, workflowId, deadline, scope);
  }

  getWorkflowStatus<T>(
    operation: string,
    workflowId: string,
    deadline: number,
    scope: WorkflowReadScope,
  ): Promise<T> {
    const target = this.resolve(operation);
    return this.client.getWorkflowStatus<T>(target.brokerBaseUrl, workflowId, deadline, scope);
  }

  hasAction(action: string): boolean {
    const target = this.resolve(action);
    return this.manifests.hasAction(target.targetRuntime, action);
  }

  getActionMetadata(action: string): ActionMetadata | undefined {
    const target = this.resolve(action);
    return this.manifests.getAction(target.targetRuntime, action);
  }

  hasWorkflow(workflow: string): boolean {
    const target = this.resolve(workflow);
    return this.manifests.hasWorkflow(target.targetRuntime, workflow);
  }

  async onApplicationBootstrap(): Promise<void> {
    await this.refreshManifests();
    const interval = this.options.manifestRefreshMs ?? 30_000;
    this.refreshTimer = setInterval(() => void this.refreshManifests(), interval);
    this.refreshTimer.unref();
  }

  onModuleDestroy(): void {
    if (this.refreshTimer) {
      clearInterval(this.refreshTimer);
    }
  }

  private resolve(operation: string) {
    const serviceName = operationService(operation);
    return resolveServiceRuntime(this.options.config, serviceName);
  }

  private async refreshManifests(): Promise<void> {
    const remoteRuntimes = new Map<string, string>();
    for (const [name, runtime] of Object.entries(this.options.config.runtimes)) {
      if (runtime.broker && name !== this.options.config.global.runtime) {
        remoteRuntimes.set(name, runtime.broker.base_url);
      }
    }
    await Promise.all(
      [...remoteRuntimes].map(async ([runtimeName, baseUrl]) => {
        try {
          const manifest = await this.client.getManifest(baseUrl, Date.now() + 5_000);
          if (manifest.runtime !== runtimeName) {
            throw new Error("Runtime manifest owner mismatch");
          }
          this.manifests.replace(runtimeName, manifest);
        } catch (error) {
          this.logger.warn(
            `Cannot refresh broker manifest for ${runtimeName}: ${error instanceof Error ? error.message : String(error)}`,
          );
        }
      }),
    );
  }
}

export function operationService(operation: string): string {
  const separator = operation.indexOf(".");
  if (separator <= 0 || separator === operation.length - 1) {
    throw new Error(`Broker operation "${operation}" must include service prefix`);
  }
  return operation.slice(0, separator);
}
