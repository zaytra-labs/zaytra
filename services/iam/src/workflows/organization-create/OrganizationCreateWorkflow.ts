import { Inject, Injectable } from "@nestjs/common";
import type { Media } from "@zaytra/broker-contracts";
import {
  BrokerWorkflows,
  commitWorkflowCompensations,
  InjectBroker,
  RetryableError,
  ServiceBroker,
  SideEffectNotAppliedError,
  SideEffectStep,
  Workflow,
  WorkflowStep,
} from "@zaytra/service-runtime";
import { v7 as uuidv7 } from "uuid";
import { Kernel } from "../../kernel/Kernel.js";
import { TransactionalStep } from "../IamTransactionalStep.js";
import type {
  OrganizationCreateParams,
  OrganizationCreateResult,
  OrganizationCreateWorkflowInput,
} from "./dto/index.js";
import { OrganizationCreateCompensateScript, OrganizationCreateScript } from "./scripts/index.js";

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

  get transactionKernel(): Kernel {
    return this.kernel;
  }

  @Workflow("organizationCreate")
  run(input: OrganizationCreateWorkflowInput): Promise<OrganizationCreateResult> {
    return this.kernel.runWithWorkflowContext(input.context, async () => {
      const organizationId = await this.generateOrganizationId();
      const result = await this.createOrganization(
        { name: input.name, displayName: input.displayName },
        organizationId,
        input.context,
      );
      if (!result.organization || result.userErrors.length > 0) {
        return result;
      }

      await this.createMediaAssetGroup(organizationId);
      commitWorkflowCompensations();
      return result;
    });
  }

  @WorkflowStep()
  private generateOrganizationId(): Promise<string> {
    return Promise.resolve(uuidv7());
  }

  @TransactionalStep()
  private createOrganization(
    input: OrganizationCreateParams,
    organizationId: string,
    context: OrganizationCreateWorkflowInput["context"],
  ): Promise<OrganizationCreateResult> {
    return this.kernel.runScript(OrganizationCreateScript, { ...input, organizationId }, context);
  }

  @TransactionalStep()
  private compensateCreateOrganization(
    input: OrganizationCreateParams,
    organizationId: string,
    context: OrganizationCreateWorkflowInput["context"],
  ): Promise<void> {
    return this.kernel.runScript(OrganizationCreateCompensateScript, { organizationId }, context);
  }

  @SideEffectStep({
    retry: PROVISION_RETRY,
    compensateOnFailure: true,
    stopCompensationOnFailure: true,
  })
  private async createMediaAssetGroup(organizationId: string): Promise<void> {
    const result = await this.broker.call<
      Media.CreateAssetGroupResult,
      Media.CreateAssetGroupParams
    >("media.createAssetGroup", { ownerType: "organization", ownerId: organizationId });
    if (result.userErrors.length === 0 && result.assetGroup?.ownerId === organizationId) {
      return;
    }
    const message = result.userErrors[0]?.message ?? "Media asset group failed";
    if (result.userErrors.some(({ code }) => code === "INTERNAL_ERROR")) {
      throw new RetryableError(message);
    }
    throw new SideEffectNotAppliedError(message);
  }

  private async compensateCreateMediaAssetGroup(organizationId: string): Promise<void> {
    const result = await this.broker.call<
      Media.DeleteAssetGroupResult,
      Media.DeleteAssetGroupParams
    >("media.deleteAssetGroup", { ownerType: "organization", ownerId: organizationId });
    if (result.userErrors.length > 0) {
      throw new Error(result.userErrors[0]?.message ?? "Failed to delete media asset group");
    }
  }
}
