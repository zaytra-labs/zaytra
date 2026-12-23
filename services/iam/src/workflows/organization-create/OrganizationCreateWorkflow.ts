import type { IamAccountScriptContext } from "../../kernel/types.js";
import { aggregateMutationAudit, type CommandApplicationFact } from "@zaytra/event-contracts";
import { emitIamEvent } from "../../services/emitIamEvent.js";
import type { Snapshot } from "@zaytra/service-config";
import { CommandEffects } from "../CommandEffects.js";
import { Inject, Injectable } from "@nestjs/common";
import type { Media } from "@zaytra/broker-contracts";
import {
  BrokerWorkflows,
  ChildWorkflowStep,
  retryDurableOperation,
  InjectBroker,
  RetryableError,
  ServiceBroker,
  SideEffectNotAppliedError,
  SideEffectStep,
  Workflow,
  WorkflowStep,
  type WorkflowExecutionContext,
} from "@zaytra/service-runtime";
import { Kernel } from "../../kernel/Kernel.js";
import { TransactionalStep } from "../IamTransactionalStep.js";
import type {
  OrganizationCreateParams,
  OrganizationCreateResult,
  OrganizationCreateWorkflowInput,
} from "./dto/index.js";
import {
  OrganizationProvisioning,
  type InitialAssignment,
} from "./scripts/OrganizationProvisioning.js";

const PROVISION_RETRY = { maxAttempts: 3, intervalSeconds: 1, backoffRate: 2 } as const;

@Injectable()
export class OrganizationCreateWorkflow extends BrokerWorkflows<
  OrganizationCreateWorkflowInput,
  OrganizationCreateResult
> {
  constructor(
    @InjectBroker("iam") broker: ServiceBroker,
    @Inject(Kernel) private readonly kernel: Kernel,
  ) {
    super(broker);
  }

  private get provisioning() {
    return new OrganizationProvisioning(this.kernel);
  }

  get transactionKernel(): Kernel {
    return this.kernel;
  }

  @Workflow("organizationCreate")
  async run(
    input: OrganizationCreateWorkflowInput,
    workflowContext?: WorkflowExecutionContext,
  ): Promise<OrganizationCreateResult> {
    const auth = workflowContext?.authorization;
    if (
      workflowContext?.scope.kind !== "instance" ||
      auth?.kind !== "account" ||
      !auth.subject.trim() ||
      !workflowContext.commandId ||
      !workflowContext.requestHash
    ) {
      return {
        organization: null,
        userErrors: [
          { code: "UNAUTHORIZED", message: "Verified platform user is required", field: null },
        ],
      };
    }
    const context = { ...input.context, userId: auth.subject };
    return this.kernel.runWithWorkflowContext(
      context,
      async () => {
        const instance = this.kernel.workflow.instanceId;
        if (!(await this.hasPolicy(instance))) {
          const snapshot = await retryDurableOperation(() => this.fetchPolicy());
          await retryDurableOperation(() => this.installInstance(snapshot, instance));
        }
        const organizationId = await this.generateOrganizationId(workflowContext);
        const result = await this.createOrganization(
          {
            name: input.name,
            displayName: input.displayName,
            invitationId: input.invitationId,
            instanceId: instance,
            provisionId: workflowContext.commandId,
          },
          organizationId,
          context,
          workflowContext,
        );
        if (!result.organization || result.userErrors.length > 0) {
          return result;
        }

        const ready = await this.confirmed(workflowContext);
        let organization = ready?.value;
        const saved = await this.initial(workflowContext);
        let receipt = saved?.value;
        if (!receipt && !ready) {
          const assigned = await retryDurableOperation(async () => {
            const resultPolicy = await this.assignment(
              organizationId,
              workflowContext.commandId!,
              "provision",
              result.organization!.initialProfile!,
            );
            if (!resultPolicy?.rejection && !resultPolicy?.iam) {
              throw new RetryableError("Missing assignment receipt");
            }
            return resultPolicy;
          });
          receipt = await retryDurableOperation(() => this.saveInitial(assigned, workflowContext));
        }
        if (receipt?.rejection) {
          if (!ready) {
            await retryDurableOperation(() =>
              this.decide(organizationId, context, false, workflowContext),
            );
          }
          if (organization) {
            throw Error("Conflicting provisioning decisions");
          }
          await this.cancel(organizationId, context, workflowContext);
          return {
            organization: null,
            userErrors: [
              {
                code: receipt.rejection,
                message: "Initial profile cannot be assigned",
                field: null,
              },
            ],
          };
        }
        if (!ready) {
          try {
            await new CommandEffects(this.kernel, workflowContext).run("provision", () =>
              this.createMediaAssetGroup(organizationId, workflowContext.commandId!),
            );
          } catch (error) {
            organization = await retryDurableOperation(() =>
              this.decide(organizationId, context, false, workflowContext),
            );
            if (!organization) {
              await this.cancel(organizationId, context, workflowContext);
              throw error;
            }
          }
          organization = await retryDurableOperation(() =>
            this.decide(organizationId, context, true, workflowContext),
          );
        }
        if (!organization) {
          await this.cancel(organizationId, context, workflowContext);
          throw new Error("Organization provisioning cancelled");
        }
        const application = await this.application(workflowContext);
        await new CommandEffects(this.kernel, workflowContext).run("activated", () =>
          this.publish(organization!, application, auth.subject, workflowContext.commandId!),
        );
        return { ...result, organization };
      },
      workflowContext,
    );
  }

  @WorkflowStep()
  private async hasPolicy(instance: string) {
    return this.provisioning.hasPolicy(instance);
  }
  @SideEffectStep()
  private async fetchPolicy() {
    try {
      const snapshot = await this.broker.call<Snapshot | undefined>(
        "operations.instancePolicy",
        {},
      );
      if (snapshot) {
        return snapshot;
      }
    } catch (error) {
      throw new RetryableError("POLICY_UNAVAILABLE", error instanceof Error ? error : undefined);
    }
    throw new RetryableError("POLICY_UNAVAILABLE");
  }
  @TransactionalStep()
  private async installInstance(snapshot: Snapshot, instance: string) {
    return this.provisioning.installInstance(snapshot, instance);
  }
  @TransactionalStep()
  private initial(ctx: WorkflowExecutionContext) {
    return this.provisioning.initial(ctx);
  }
  @TransactionalStep()
  private saveInitial(snapshot: InitialAssignment, ctx: WorkflowExecutionContext) {
    return this.provisioning.saveInitial(snapshot, ctx);
  }
  @ChildWorkflowStep()
  private assignment(
    target: string,
    commandKey: string,
    kind: "provision" | "cancel",
    profileCode?: string,
  ) {
    return this.broker.runWorkflow<InitialAssignment>(
      "operations.applyEntitlements",
      { principal: "iam", change: { target, kind, commandKey, profileCode } },
      { source: "client", clientKey: commandKey, apiKeyId: kind + ":" + target },
      {
        queueName: "aggregate_mutations",
        enqueueOptions: { queuePartitionKey: target + ":entitlement:" + target },
      },
    );
  }
  @TransactionalStep()
  private async application(ctx: WorkflowExecutionContext) {
    return this.provisioning.application(ctx);
  }
  @ChildWorkflowStep()
  private async publish(
    org: NonNullable<OrganizationCreateResult["organization"]>,
    application: CommandApplicationFact,
    ownerUserId: string,
    id: string,
  ) {
    const instanceId = this.kernel.workflow.instanceId;
    const eventType = "organization.activated";
    const subject = application.subject;
    const audit = aggregateMutationAudit(eventType, {
      aggregate: subject,
      scope: "INSTANCE",
      platform: { source: "TENANT", organizationId: org.id },
      projectId: null,
      action: "CREATE",
      command: "organizationCreate",
      applications: [application],
      operations: [{ position: 0, type: "organizationCreate", action: "CREATE", changes: [] }],
    });
    await emitIamEvent(
      this.broker,
      {
        eventType,
        subject,
        audit,
        emitKey: id,
        context: { instanceId },
        actor: { type: "user", id: ownerUserId },
        payload: {
          organizationId: org.id,
          handle: org.name,
          ownerUserId,
          activatedAt: application.appliedAt,
          initialProfileCode: org.initialProfile!,
        },
      },
      { source: "workflow", workflowId: id, stepId: "activate" },
      { workflowContext: { callerService: "iam", scope: { kind: "instance", instanceId } } },
    );
  }
  private async cancel(
    organizationId: string,
    context: IamAccountScriptContext,
    registry?: WorkflowExecutionContext,
  ) {
    await new CommandEffects(this.kernel, registry).run("cancelPolicy", () =>
      retryDurableOperation(() => this.assignment(organizationId, registry!.commandId!, "cancel")),
    );
    await new CommandEffects(this.kernel, registry).run("removeMedia", () =>
      this.removeMedia(organizationId, registry!.commandId!),
    );
    await retryDurableOperation(() => this.cancelLocal(organizationId, context, registry));
  }
  @TransactionalStep()
  private cancelLocal(
    organizationId: string,
    context: IamAccountScriptContext,
    registry?: WorkflowExecutionContext,
  ) {
    return this.provisioning.cancelLocal(organizationId, context, registry);
  }
  @TransactionalStep()
  private decide(
    organizationId: string,
    context: IamAccountScriptContext,
    confirm: boolean,
    registry?: WorkflowExecutionContext,
  ) {
    return this.provisioning.decide(organizationId, context, confirm, registry);
  }

  @TransactionalStep()
  private generateOrganizationId(ctx?: WorkflowExecutionContext) {
    return this.provisioning.generateOrganizationId(ctx);
  }

  @WorkflowStep()
  private async confirmed(ctx?: WorkflowExecutionContext) {
    return this.provisioning.confirmed(ctx);
  }

  @TransactionalStep()
  private createOrganization(
    input: OrganizationCreateParams,
    organizationId: string,
    context: IamAccountScriptContext,
    registry?: WorkflowExecutionContext,
  ): Promise<OrganizationCreateResult> {
    return this.provisioning.createOrganization(input, organizationId, context, registry);
  }

  @SideEffectStep({
    retry: PROVISION_RETRY,
  })
  private async createMediaAssetGroup(organizationId: string, provisionId: string): Promise<void> {
    const result = await this.broker.call<
      Media.CreateAssetGroupResult,
      Media.CreateAssetGroupParams
    >("media.createAssetGroup", {
      ownerType: "organization",
      ownerId: organizationId,
      provisionId,
    });
    if (
      result.userErrors.length === 0 &&
      result.assetGroup?.ownerType === "organization" &&
      result.assetGroup.ownerId === organizationId
    ) {
      return;
    }
    const message = result.userErrors[0]?.message ?? "Media asset group failed";
    if (result.userErrors.some(({ code }) => code === "INTERNAL_ERROR")) {
      throw new RetryableError(message);
    }
    throw new SideEffectNotAppliedError(message);
  }

  @SideEffectStep({ retry: PROVISION_RETRY })
  private async removeMedia(organizationId: string, provisionId: string): Promise<void> {
    const result = await this.broker.call<
      Media.DeleteAssetGroupResult,
      Media.DeleteAssetGroupParams
    >("media.deleteAssetGroup", {
      ownerType: "organization",
      ownerId: organizationId,
      provisionId,
    });
    if (result.userErrors.length > 0) {
      throw new Error(result.userErrors[0]?.message ?? "Failed to delete media asset group");
    }
  }
}
