import { endpointRepairAlerts } from "../../http-ingress/AppsHttpMetrics.js";
import { Inject, Injectable } from "@nestjs/common";
import {
  BrokerWorkflows,
  DBOS,
  InjectBroker,
  type ServiceBroker,
  Workflow,
  WorkflowStep,
  ChildWorkflowStep,
  createTransactionalStep,
} from "@zaytra/service-runtime";
import { buildAppInstallationQueuePartitionKey } from "../appInstallationWorkflowQueue.js";
import { AppInstallationReceiverTokenStore } from "../../control-plane/AppInstallationReceiverTokenStore.js";
import { Repository } from "../../repositories/Repository.js";
import { AppsRuntimeRouter } from "../../runtime/AppsRuntimeRouter.js";
import { AppRuntimeRegistry } from "../../runtime/AppRuntimeRegistry.js";
import type { AppEndpointChangedWorkflowInput } from "./dto/index.js";
function TransactionalStep(): MethodDecorator {
  return createTransactionalStep<AppEndpointChangedWorkflow>({
    txManager: (self) => self.repository.txManager,
    dataSource: (self) => self.repository.dbosDataSource,
  });
}
@Injectable()
export class AppEndpointChangedWorkflow extends BrokerWorkflows<
  AppEndpointChangedWorkflowInput,
  { endpointConfirmed: boolean }
> {
  constructor(
    @InjectBroker("apps") broker: ServiceBroker,
    @Inject(AppInstallationReceiverTokenStore)
    private readonly tokens: AppInstallationReceiverTokenStore,
    @Inject(Repository) readonly repository: Repository,
    @Inject(AppsRuntimeRouter) private readonly router: AppsRuntimeRouter,
    @Inject(AppRuntimeRegistry) private readonly runtimes: AppRuntimeRegistry,
  ) {
    super(broker);
  }
  @Workflow("appEndpointChanged", { idempotencyStrategy: "workflow" })
  async run(input: AppEndpointChangedWorkflowInput) {
    if (!(await this.isCurrent(input))) {
      return { endpointConfirmed: true };
    }
    for (let attempt = 0; attempt < 3; attempt++) {
      if (attempt) {
        await DBOS.sleep(attempt === 1 ? 1000 : 5000);
      }
      if (!(await this.isCurrent(input))) {
        return { endpointConfirmed: true };
      }
      if (await this.invoke(input)) {
        await this.confirm(input);
        return { endpointConfirmed: true };
      }
    }
    await this.markFailed(input);
    return { endpointConfirmed: false };
  }
  @WorkflowStep() private async isCurrent(input: AppEndpointChangedWorkflowInput) {
    const installation = await this.repository.installation.findById(input.installationId);
    const current = await this.tokens.current(input.installationId);
    return (
      installation?.status === "ACTIVE" &&
      installation.appCode === input.appCode &&
      current.tokenId === input.tokenId
    );
  }
  @WorkflowStep({ timeoutMs: 11000 }) private async invoke(input: AppEndpointChangedWorkflowInput) {
    const runtime = this.runtimes.get(input.appCode);
    if (!runtime || runtime.status !== "READY") {
      return false;
    }
    const action = runtime?.definition.manifest.lifecycle.endpointChangedAction;
    if (!action) {
      return true;
    }
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        this.router.invoke(
          input.appCode,
          action,
          { tokenId: input.tokenId, reason: input.reason },
          { installationId: input.installationId },
        ),
        new Promise<never>((_resolve, reject) => {
          timer = setTimeout(() => reject(new Error("APP_ENDPOINT_CHANGE_FAILED")), 10_000);
        }),
      ]);
      return true;
    } catch {
      return false;
    } finally {
      if (timer) {
        clearTimeout(timer);
      }
    }
  }
  @TransactionalStep() private async confirm(input: AppEndpointChangedWorkflowInput) {
    if ((await this.tokens.confirmEndpoint(input.installationId, input.tokenId)) !== "confirmed") {
      return;
    }
    const installation = await this.repository.installation.findById(input.installationId);
    if (installation?.lastErrorCode === "APP_ENDPOINT_CHANGE_FAILED") {
      await this.repository.installation.update(input.installationId, {
        healthStatus: "HEALTHY",
        lastErrorCode: null,
        lastErrorMessage: null,
      });
    }
  }
  @TransactionalStep() private markFailed(input: AppEndpointChangedWorkflowInput) {
    return this.repository.installation.update(input.installationId, {
      healthStatus: "DEGRADED",
      lastErrorCode: "APP_ENDPOINT_CHANGE_FAILED",
      lastErrorMessage: "Failed to confirm the provider callback address.",
    });
  }
}

@Injectable()
export class AppEndpointRepairWorkflow extends BrokerWorkflows<
  AppEndpointChangedWorkflowInput,
  void
> {
  constructor(@InjectBroker("apps") broker: ServiceBroker) {
    super(broker);
  }
  @Workflow("appEndpointRepair", { idempotencyStrategy: "workflow" })
  async run(input: AppEndpointChangedWorkflowInput) {
    const startedAt = await DBOS.now();
    let alerted = false;
    for (let attempt = 0; ; attempt++) {
      await DBOS.sleep(Math.min(60_000 * 2 ** Math.min(attempt, 4), 900_000));
      if (!alerted && (await DBOS.now()) - startedAt >= 900_000) {
        await this.alert(input);
        alerted = true;
      }
      const result = await this.repair(input, attempt);
      if (result.endpointConfirmed) {
        return;
      }
    }
  }
  @WorkflowStep() private alert(input: AppEndpointChangedWorkflowInput) {
    endpointRepairAlerts.add(1, { appCode: input.appCode });
  }
  @ChildWorkflowStep() private repair(input: AppEndpointChangedWorkflowInput, attempt: number) {
    return this.broker.runWorkflow<{ endpointConfirmed: boolean }>(
      "apps.appEndpointRepairAttempt",
      input,
      {
        source: "workflow",
        organizationId: input.organizationId,
        workflowId: DBOS.workflowID!,
        stepId: "repairEndpoint",
        callId: String(attempt),
      },
      {
        workflowContext: this.workflowExecution,
        queueName: "aggregate_mutations",
        enqueueOptions: {
          queuePartitionKey: buildAppInstallationQueuePartitionKey({
            projectId: input.projectId,
            appInstallationId: input.installationId,
          }),
        },
      },
    );
  }
}

@Injectable()
export class AppEndpointRepairAttemptWorkflow extends BrokerWorkflows<
  AppEndpointChangedWorkflowInput,
  { endpointConfirmed: boolean }
> {
  constructor(@InjectBroker("apps") broker: ServiceBroker) {
    super(broker);
  }
  @Workflow("appEndpointRepairAttempt", { idempotencyStrategy: "workflow" })
  run(input: AppEndpointChangedWorkflowInput) {
    return this.broker.runWorkflow<{ endpointConfirmed: boolean }>(
      "apps.appEndpointChanged",
      input,
      {
        source: "workflow",
        organizationId: input.organizationId,
        workflowId: DBOS.workflowID!,
        stepId: "endpointChanged",
        callId: input.tokenId,
      },
      { workflowContext: this.workflowExecution },
    );
  }
}
