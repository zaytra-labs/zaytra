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
  type WorkflowExecutionContext,
} from "@zaytra/service-runtime";
import { CommandEffects } from "../CommandEffects.js";
import type { IamAccountScriptContext } from "../../kernel/types.js";
import { userUpdateProfileInputSchema } from "./dto/index.js";
import { Kernel } from "../../kernel/Kernel.js";
import { TransactionalStep } from "../IamTransactionalStep.js";
import type {
  AvatarAttachment,
  UserUpdateProfileParams,
  UserUpdateProfileReadResult,
  UserUpdateProfileResult,
  UserUpdateProfileWorkflowInput,
} from "./dto/index.js";
import { UserUpdateProfileReadScript, UserUpdateProfileScript } from "./scripts/index.js";

const MEDIA_RETRY = { maxAttempts: 3, intervalSeconds: 1, backoffRate: 2 } as const;

interface ProfileOutcome {
  readonly result: UserUpdateProfileResult;
  readonly unlink: AvatarAttachment | null;
}

function unauthenticated(): UserUpdateProfileResult {
  return {
    userErrors: [
      { code: "UNAUTHENTICATED", message: "Verified platform user is required", field: null },
    ],
  };
}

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
  async run(
    input: UserUpdateProfileWorkflowInput,
    execution?: WorkflowExecutionContext,
  ): Promise<UserUpdateProfileResult> {
    const auth = execution?.authorization;
    if (
      execution?.scope.kind !== "instance" ||
      auth?.kind !== "account" ||
      !auth.subject.trim() ||
      !execution.commandId ||
      !execution.requestHash
    ) {
      return unauthenticated();
    }
    const userId = auth.subject;
    const attachmentId = execution.commandId;
    const context = { ...input.context, userId };
    return this.kernel.runWithWorkflowContext(
      context,
      async () => {
        // A replacement execution may have no DBOS checkpoints. Read the decision before
        // looking at the current avatar, linking a new one or applying another write.
        const saved = await this.profileResult(execution);
        let outcome = saved?.value;
        if (!outcome) {
          const parsed = userUpdateProfileInputSchema.safeParse(input);
          if (!parsed.success) {
            return {
              userErrors: parsed.error.issues.map((issue) => ({
                code: "INVALID_INPUT",
                message: issue.message,
                field: issue.path.map((part) => (part === "image" ? "avatarId" : String(part))),
              })),
            };
          }
          const current = await this.readUserProfile(context, execution);
          if (!current) {
            return unauthenticated();
          }
          if (!current.found) {
            return {
              userErrors: [{ code: "NOT_FOUND", message: "User not found", field: ["userId"] }],
            };
          }
          const { image, ...fields } = parsed.data;
          let avatar: AvatarAttachment | null | undefined;
          if (image !== undefined && image !== (current.avatar?.fileId ?? null)) {
            avatar = image === null ? null : { fileId: image, attachmentId };
          }
          if (avatar) {
            const linked = await this.linkAvatarBackRef(userId, avatar);
            if (!linked.success) {
              return { userErrors: [mediaLinkError(linked, "avatarId")] };
            }
          }
          outcome = await this.updateUserProfile(
            { ...fields, avatar, userId },
            context,
            execution,
            current.avatar,
          );
        }
        // From this point the receipt owns cleanup, including an unsuccessful write.
        commitWorkflowCompensations();
        const { result, unlink } = outcome;
        if (unlink) {
          await new CommandEffects(this.kernel, execution).run("unlinkAvatar", () =>
            this.unlinkAvatarBackRef(userId, unlink),
          );
        }
        return result;
      },
      execution,
    );
  }

  @WorkflowStep()
  private profileResult(execution: WorkflowExecutionContext) {
    return this.kernel.repository.commandResults.read<ProfileOutcome>(
      execution,
      "userUpdateProfile",
    );
  }

  @TransactionalStep()
  private updateUserProfile(
    input: UserUpdateProfileParams,
    context: IamAccountScriptContext,
    execution: WorkflowExecutionContext,
    previousAvatar: AvatarAttachment | null,
  ): Promise<ProfileOutcome> {
    return this.kernel.repository.commandResults.once(execution, "userUpdateProfile", async () => {
      const result = await this.kernel.runScript(UserUpdateProfileScript, input, context);
      if (input.avatar === undefined) {
        return { result, unlink: null };
      }
      const applied = result.userId === context.userId && result.userErrors.length === 0;
      return { result, unlink: applied ? previousAvatar : input.avatar };
    });
  }

  @WorkflowStep()
  private async readUserProfile(
    context: IamAccountScriptContext,
    execution: WorkflowExecutionContext,
  ): Promise<UserUpdateProfileReadResult | null> {
    if (
      !execution.authorization ||
      !(await this.kernel.applicationTokenValidation.verifyWorkflowGrant(execution.authorization))
    ) {
      return null;
    }
    return this.kernel.runScript(UserUpdateProfileReadScript, { userId: context.userId }, context);
  }

  @SideEffectStep({ retry: MEDIA_RETRY, compensateOnFailure: true })
  private async linkAvatarBackRef(
    userId: string,
    avatar: AvatarAttachment,
  ): Promise<Media.FileLinkResult> {
    const result = await this.linkAvatarMediaReference(userId, avatar);
    if (result.code === "LINK_FAILED") {
      throw new RetryableError("Unable to attach avatar media file");
    }
    return result;
  }

  private compensateLinkAvatarBackRef(userId: string, avatar: AvatarAttachment): Promise<void> {
    return this.unlinkAvatarMediaReference(userId, avatar);
  }

  @SideEffectStep({ retry: MEDIA_RETRY })
  private unlinkAvatarBackRef(userId: string, avatar: AvatarAttachment): Promise<void> {
    return this.unlinkAvatarMediaReference(userId, avatar);
  }

  private async unlinkAvatarMediaReference(
    userId: string,
    avatar: AvatarAttachment,
  ): Promise<void> {
    const result = await this.broker.call<Media.FileUnlinkResult, Media.FileUnlinkParams>(
      "media.fileUnlink",
      {
        ...avatar,
        entityRef: { service: "iam", entityType: "user", entityId: userId },
        role: "avatar",
      },
    );
    if (!result.success) {
      throw new RetryableError("Unable to detach avatar media file");
    }
  }

  private linkAvatarMediaReference(
    userId: string,
    avatar: AvatarAttachment,
  ): Promise<Media.FileLinkResult> {
    return this.broker.call<Media.FileLinkResult, Media.FileLinkParams>("media.fileLink", {
      ...avatar,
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
