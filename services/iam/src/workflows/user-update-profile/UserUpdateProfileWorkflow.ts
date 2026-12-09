import { Inject, Injectable } from "@nestjs/common";
import type { Media } from "@zaytra/broker-contracts";
import {
  BrokerWorkflows,
  commitWorkflowCompensations,
  InjectBroker,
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
  UserUpdateProfileParams,
  UserUpdateProfileReadResult,
  UserUpdateProfileResult,
  UserUpdateProfileWorkflowInput,
} from "./dto/index.js";
import { UserUpdateProfileReadScript, UserUpdateProfileScript } from "./scripts/index.js";

const MEDIA_RETRY = { maxAttempts: 3, intervalSeconds: 1, backoffRate: 2 } as const;

@Injectable()
export class UserUpdateProfileWorkflow extends BrokerWorkflows<
  UserUpdateProfileWorkflowInput,
  UserUpdateProfileResult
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

  @Workflow("userUpdateProfile")
  run(input: UserUpdateProfileWorkflowInput): Promise<UserUpdateProfileResult> {
    return this.kernel.runWithWorkflowContext(input.context, async () => {
      const { nextAvatarId, context, ...updateParams } = input;
      const current = await this.readUserProfile(input.userId, context);
      if (!current.found) {
        return {
          userId: undefined,
          userErrors: [{ code: "NOT_FOUND", message: "User not found", field: ["userId"] }],
        };
      }
      const previousAvatarId = current.avatarId;
      const avatarChanged = nextAvatarId !== undefined && previousAvatarId !== nextAvatarId;
      let nextAvatarLinked = false;

      if (avatarChanged && nextAvatarId) {
        const linkResult = await this.linkAvatarBackRef(input.userId, nextAvatarId);
        if (!linkResult.success) {
          return { userId: undefined, userErrors: [mediaLinkError(linkResult, "avatarId")] };
        }
        nextAvatarLinked = true;
      }

      const result = await this.updateUserProfile(updateParams, context);
      if (!result.userId || result.userErrors.length > 0) {
        if (nextAvatarLinked && nextAvatarId) {
          await this.cleanupAvatarBackRef(input.userId, nextAvatarId);
        }
        return result;
      }

      commitWorkflowCompensations();
      if (avatarChanged && previousAvatarId) {
        await this.unlinkAvatarBackRef(input.userId, previousAvatarId);
      }
      return result;
    });
  }

  @TransactionalStep()
  private updateUserProfile(
    input: UserUpdateProfileParams,
    context: UserUpdateProfileWorkflowInput["context"],
  ): Promise<UserUpdateProfileResult> {
    return this.kernel.runScript(UserUpdateProfileScript, input, context);
  }

  @WorkflowStep()
  private readUserProfile(
    userId: string,
    context: UserUpdateProfileWorkflowInput["context"],
  ): Promise<UserUpdateProfileReadResult> {
    return this.kernel.runScript(UserUpdateProfileReadScript, { userId }, context);
  }

  @SideEffectStep({ retry: MEDIA_RETRY, compensateOnFailure: true })
  private async linkAvatarBackRef(userId: string, fileId: string): Promise<Media.FileLinkResult> {
    const result = await this.linkAvatarMediaReference(userId, fileId);
    if (result.code === "LINK_FAILED") {
      throw new RetryableError("Unable to attach avatar media file");
    }
    return result;
  }

  private compensateLinkAvatarBackRef(userId: string, fileId: string): Promise<void> {
    return this.unlinkAvatarMediaReference(userId, fileId);
  }

  @SideEffectStep({ retry: MEDIA_RETRY })
  private cleanupAvatarBackRef(userId: string, fileId: string): Promise<void> {
    return this.unlinkAvatarMediaReference(userId, fileId);
  }

  @SideEffectStep({ retry: MEDIA_RETRY })
  private unlinkAvatarBackRef(userId: string, fileId: string): Promise<void> {
    return this.unlinkAvatarMediaReference(userId, fileId);
  }

  private async unlinkAvatarMediaReference(userId: string, fileId: string): Promise<void> {
    const result = await this.broker.call<Media.FileUnlinkResult, Media.FileUnlinkParams>(
      "media.fileUnlink",
      {
        fileId,
        entityRef: { service: "iam", entityType: "user", entityId: userId },
        role: "avatar",
      },
    );
    if (!result.success) {
      throw new RetryableError("Unable to detach avatar media file");
    }
  }

  private linkAvatarMediaReference(userId: string, fileId: string): Promise<Media.FileLinkResult> {
    return this.broker.call<Media.FileLinkResult, Media.FileLinkParams>("media.fileLink", {
      fileId,
      entityRef: { service: "iam", entityType: "user", entityId: userId },
      owner: { type: "user_profile", id: userId },
      role: "avatar",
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
