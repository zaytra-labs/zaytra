import { Inject, Injectable } from "@nestjs/common";
import type { Media } from "@zaytra/broker-contracts";
import {
  BrokerWorkflows,
  commitWorkflowCompensations,
  InjectBroker,
  Policy,
  RetryableError,
  ServiceBroker,
  SideEffectStep,
  Workflow,
  WorkflowStep,
  type UserError,
} from "@zaytra/service-runtime";
import { Kernel } from "../../kernel/Kernel.js";
import { TransactionalStep } from "../IamTransactionalStep.js";
import type {
  OrganizationUpdateParams,
  OrganizationUpdateReadResult,
  OrganizationUpdateResult,
  OrganizationUpdateWorkflowInput,
} from "./dto/index.js";
import { OrganizationUpdateReadScript, OrganizationUpdateScript } from "./scripts/index.js";

const MEDIA_RETRY = { maxAttempts: 3, intervalSeconds: 1, backoffRate: 2 } as const;

@Injectable()
export class OrganizationFieldsUpdateWorkflow extends BrokerWorkflows<
  OrganizationUpdateWorkflowInput,
  OrganizationUpdateResult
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

  @Workflow("organizationFieldsUpdate")
  @Policy<OrganizationUpdateWorkflowInput>({
    resource: "org.profile",
    action: "write",
    organizationId: (_self, input) => input.organizationId,
  })
  run(input: OrganizationUpdateWorkflowInput): Promise<OrganizationUpdateResult> {
    return this.kernel.runWithWorkflowContext(input.context, async () => {
      const { nextLogoId, context, ...updateParams } = input;
      const current = await this.readOrganization(input.organizationId, context);
      if (!current.found) {
        return {
          organization: null,
          userErrors: [
            { code: "NOT_FOUND", message: "Organization not found", field: ["organizationId"] },
          ],
        };
      }
      const previousLogoId = current.logoId;
      const logoChanged = nextLogoId !== undefined && previousLogoId !== nextLogoId;
      let nextLogoLinked = false;

      if (logoChanged && nextLogoId) {
        const linkResult = await this.linkLogoBackRef(input.organizationId, nextLogoId);
        if (!linkResult.success) {
          return { organization: null, userErrors: [mediaLinkError(linkResult, "logoId")] };
        }
        nextLogoLinked = true;
      }

      const result = await this.updateOrganization(updateParams, context);
      if (!result.organization || result.userErrors.length > 0) {
        if (nextLogoLinked && nextLogoId) {
          await this.cleanupLogoBackRef(input.organizationId, nextLogoId);
        }
        return result;
      }

      commitWorkflowCompensations();
      if (logoChanged && previousLogoId) {
        await this.unlinkLogoBackRef(input.organizationId, previousLogoId);
      }
      return result;
    });
  }

  @TransactionalStep()
  private updateOrganization(
    input: OrganizationUpdateParams,
    context: OrganizationUpdateWorkflowInput["context"],
  ): Promise<OrganizationUpdateResult> {
    return this.kernel.runScript(OrganizationUpdateScript, input, context);
  }

  @WorkflowStep()
  private readOrganization(
    organizationId: string,
    context: OrganizationUpdateWorkflowInput["context"],
  ): Promise<OrganizationUpdateReadResult> {
    return this.kernel.runScript(OrganizationUpdateReadScript, { organizationId }, context);
  }

  @SideEffectStep({ retry: MEDIA_RETRY, compensateOnFailure: true })
  private async linkLogoBackRef(
    organizationId: string,
    fileId: string,
  ): Promise<Media.FileLinkResult> {
    const result = await this.linkLogoMediaReference(organizationId, fileId);
    if (result.code === "LINK_FAILED") {
      throw new RetryableError("Unable to attach organization logo media file");
    }
    return result;
  }

  private compensateLinkLogoBackRef(organizationId: string, fileId: string): Promise<void> {
    return this.unlinkLogoMediaReference(organizationId, fileId);
  }

  @SideEffectStep({ retry: MEDIA_RETRY })
  private cleanupLogoBackRef(organizationId: string, fileId: string): Promise<void> {
    return this.unlinkLogoMediaReference(organizationId, fileId);
  }

  @SideEffectStep({ retry: MEDIA_RETRY })
  private unlinkLogoBackRef(organizationId: string, fileId: string): Promise<void> {
    return this.unlinkLogoMediaReference(organizationId, fileId);
  }

  private async unlinkLogoMediaReference(organizationId: string, fileId: string): Promise<void> {
    const result = await this.broker.call<Media.FileUnlinkResult, Media.FileUnlinkParams>(
      "media.fileUnlink",
      {
        fileId,
        entityRef: {
          service: "iam",
          entityType: "organization",
          entityId: organizationId,
        },
        role: "logo",
      },
    );
    if (!result.success) {
      throw new RetryableError("Unable to detach organization logo media file");
    }
  }

  private linkLogoMediaReference(
    organizationId: string,
    fileId: string,
  ): Promise<Media.FileLinkResult> {
    return this.broker.call<Media.FileLinkResult, Media.FileLinkParams>("media.fileLink", {
      fileId,
      entityRef: {
        service: "iam",
        entityType: "organization",
        entityId: organizationId,
      },
      owner: { type: "organization", id: organizationId },
      role: "logo",
    });
  }
}

function mediaLinkError(result: Media.FileLinkResult, field: string): UserError {
  switch (result.code) {
    case "FILE_NOT_FOUND":
      return { code: "MEDIA_FILE_NOT_FOUND", message: "Media file not found", field: [field] };
    case "FILE_INACTIVE":
      return { code: "MEDIA_FILE_INACTIVE", message: "Media file is not active", field: [field] };
    case "OWNER_MISMATCH":
      return {
        code: "MEDIA_FILE_FORBIDDEN",
        message: "Media file does not belong to this owner",
        field: [field],
      };
    case "LINK_FAILED":
    case "LINKED":
      return { code: "MEDIA_LINK_FAILED", message: "Unable to attach media file", field: [field] };
  }
}
