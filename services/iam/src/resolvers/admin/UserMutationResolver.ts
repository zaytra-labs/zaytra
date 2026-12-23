import { userUpdateProfileInputSchema } from "../../workflows/user-update-profile/dto/index.js";
import {
  decodeGlobalIdByType,
  encodeGlobalIdByType,
  GlobalIdEntity,
} from "@zaytra/graphql-global-id";
import { IAMType } from "./IAMType.js";
import {
  IAM_AGGREGATE_MUTATIONS_QUEUE,
  type UserUpdateProfileResult,
  type UserUpdateProfileWorkflowInput,
} from "../../workflows/index.js";
import {
  UserOperationType,
  type MutationUserUpdateArgs,
} from "../../api/graphql-admin/generated/types.js";
import { UserUpdateInputSchema } from "../../api/graphql-admin/generated/schemas.js";

export class UserMutationResolver extends IAMType<Record<string, never>> {
  async userUpdate(args: MutationUserUpdateArgs) {
    const parsedOperations = UserUpdateInputSchema().safeParse(args.operations);
    if (!parsedOperations.success) {
      return {
        user: null,
        operationResults: [],
        userErrors: parsedOperations.error.issues.map((issue) => ({
          code: issue.code,
          message: issue.message,
          field: issue.path.length > 0 ? ["operations", ...issue.path.map(String)] : ["operations"],
        })),
      };
    }
    const input = parsedOperations.data.profile;
    const { currentUser, kernel, adminContext } = this.$ctx;
    if (
      !currentUser?.id ||
      !adminContext ||
      adminContext.user.id !== currentUser.id ||
      adminContext.sessionId !== currentUser.sessionId
    ) {
      return {
        user: null,
        operationResults: [],
        userErrors: [
          {
            code: "UNAUTHENTICATED",
            message: "You must be logged in to update your profile",
            field: null,
          },
        ],
      };
    }

    // The workflow validates and links a new avatar before persisting its ID.
    const broker = kernel.getServices().broker;

    let nextAvatarId: string | null | undefined;

    if (input.avatarId !== undefined) {
      if (input.avatarId) {
        try {
          nextAvatarId = decodeGlobalIdByType(input.avatarId, GlobalIdEntity.File);
        } catch {
          nextAvatarId = input.avatarId;
        }
      } else {
        nextAvatarId = null;
      }
    }

    const parsedProfile = userUpdateProfileInputSchema.safeParse({
      firstName: input.firstName ?? undefined,
      lastName: input.lastName ?? undefined,
      locale: input.locale ?? undefined,
      image: nextAvatarId,
    });
    if (!parsedProfile.success) {
      return {
        user: null,
        operationResults: [],
        userErrors: parsedProfile.error.issues.map((issue) => ({
          code: "INVALID_INPUT",
          message: issue.message,
          field: [
            "operations",
            "profile",
            ...issue.path.map((part) => (part === "image" ? "avatarId" : String(part))),
          ],
        })),
      };
    }
    const profile = parsedProfile.data;
    const workflowInput: UserUpdateProfileWorkflowInput = {
      ...profile,
      context: {
        requestId: this.$ctx.requestId,
        requestTimestamp: this.$ctx.requestTimestamp,
        locale: profile.locale ?? "en",
      },
    };
    const result = await broker.runWorkflow<
      UserUpdateProfileResult,
      UserUpdateProfileWorkflowInput
    >(
      "iam.userUpdateProfile",
      workflowInput,
      {
        source: "time-window",
        actorId: currentUser.id,
        resourceId: currentUser.id,
        operation: "userUpdateProfile",
        content: profile,
        requestTimestamp: this.$ctx.requestTimestamp,
        windowMs: 5_000,
      },
      {
        adminContext,
        queueName: IAM_AGGREGATE_MUTATIONS_QUEUE,
        enqueueOptions: {
          queuePartitionKey: `${kernel.workflow.instanceId}:user:${currentUser.id}`,
        },
      },
    );

    const errors = result.userErrors.map(({ code, message, field }) => ({
      code,
      message,
      field: field ?? null,
    }));
    const applied = errors.length === 0 && !!result.userId;
    return {
      user: applied ? await this.resolvers.user(currentUser.id) : null,
      operationResults: [
        {
          type: UserOperationType.Profile,
          applied,
          entityId: applied ? encodeGlobalIdByType(currentUser.id, GlobalIdEntity.User) : null,
          errors,
        },
      ],
      userErrors: errors,
    };
  }
}
