import { Inject, Injectable } from "@nestjs/common";
import type { Media } from "@zaytra/broker-contracts";
import {
  BrokerWorkflows,
  InjectBroker,
  Policy,
  RetryableError,
  ServiceBroker,
  SideEffectStep,
  Workflow,
} from "@zaytra/service-runtime";
import { Kernel } from "../../kernel/Kernel.js";
import { TransactionalStep } from "../IamTransactionalStep.js";
import type {
  OrganizationDeleteParams,
  OrganizationDeleteResult,
  OrganizationDeleteWorkflowInput,
} from "./dto/index.js";
import { OrganizationDeleteScript } from "./scripts/index.js";

const CLEANUP_RETRY = { maxAttempts: 3, intervalSeconds: 1, backoffRate: 2 } as const;

@Injectable()
export class OrganizationDeleteWorkflow extends BrokerWorkflows<
  OrganizationDeleteWorkflowInput,
  OrganizationDeleteResult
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

  @Workflow("organizationDelete")
  @Policy<OrganizationDeleteWorkflowInput>({
    resource: "org.profile",
    action: "admin",
    organizationId: (_self, input) => input.organizationId,
    domain: "org",
  })
  run(input: OrganizationDeleteWorkflowInput): Promise<OrganizationDeleteResult> {
    return this.kernel.runWithWorkflowContext(input.context, async () => {
      const result = await this.deleteOrganization(input, input.context);
      if (!result.deletedOrganizationId || result.userErrors.length > 0) {
        return result;
      }
      await this.deleteMediaAssetGroup(result.deletedOrganizationId);
      await this.unlinkBackRefs(result.deletedOrganizationId);
      return result;
    });
  }

  @TransactionalStep()
  private deleteOrganization(
    input: OrganizationDeleteParams,
    context: OrganizationDeleteWorkflowInput["context"],
  ): Promise<OrganizationDeleteResult> {
    return this.kernel.runScript(OrganizationDeleteScript, input, context);
  }

  @SideEffectStep({ retry: CLEANUP_RETRY })
  private async deleteMediaAssetGroup(organizationId: string): Promise<void> {
    const result = await this.broker.call<
      Media.DeleteAssetGroupResult,
      Media.DeleteAssetGroupParams
    >("media.deleteAssetGroup", { ownerType: "organization", ownerId: organizationId });
    if (result.userErrors.length > 0) {
      throw new RetryableError(
        result.userErrors[0]?.message ?? "Failed to delete organization media asset group",
      );
    }
  }

  @SideEffectStep({ retry: CLEANUP_RETRY })
  private async unlinkBackRefs(organizationId: string): Promise<void> {
    await this.broker.call<Media.EntityDeletedResult, Media.EntityDeletedParams>(
      "media.entityDeleted",
      {
        entityRef: {
          service: "iam",
          entityType: "organization",
          entityId: organizationId,
        },
      },
    );
  }
}
