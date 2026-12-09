import { revokePlatformSessions } from "../../workflows/revokePlatformSessions.js";
import { ZodResolver } from "@zaytra/graphql-resolver";
import {
  decodeGlobalIdByType,
  encodeGlobalIdByType,
  GlobalIdEntity,
} from "@zaytra/graphql-global-id";
import { IAMType } from "./IAMType.js";
import { UserUpdateEmailScript } from "../../scripts/user/UserUpdateEmailScript.js";
import { UserUpdatePasswordScript } from "../../scripts/user/UserUpdatePasswordScript.js";
import {
  IAM_AGGREGATE_MUTATIONS_QUEUE,
  type UserUpdateProfileResult,
  type UserUpdateProfileWorkflowInput,
} from "../../workflows/index.js";
import type {
  UserUpdateProfileInput,
  UserUpdateEmailInput,
  UserUpdatePasswordInput,
  SessionRevokeInput,
  UserMutationUserUpdateArgs,
} from "../../api/graphql-admin/generated/types.js";
import {
  UserOperationType,
  UserSessionOperationAction,
} from "../../api/graphql-admin/generated/types.js";
import {
  UserUpdateProfileInputSchema,
  UserUpdateEmailInputSchema,
  UserUpdatePasswordInputSchema,
  SessionRevokeInputSchema,
  UserUpdateInputSchema,
} from "../../api/graphql-admin/generated/schemas.js";

type UserMutationError = {
  code: string;
  message: string;
  field: string[] | null;
};

/**
 * UserMutation namespace resolver.
 * Handles user profile, email, and password updates.
 */
export class UserMutationResolver extends IAMType<Record<string, never>> {
  async userUpdate(args: UserMutationUserUpdateArgs) {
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
    const operations = parsedOperations.data;
    const currentUserId = this.$ctx.currentUser?.id;
    if (!currentUserId) {
      const error: UserMutationError = {
        code: "UNAUTHENTICATED",
        message: "You must be logged in to update your account",
        field: null,
      };
      return { user: null, operationResults: [], userErrors: [error] };
    }

    const operationResults: Array<{
      type: UserOperationType;
      applied: boolean;
      entityId: string | null;
      revokedSessionCount: number | null;
      errors: UserMutationError[];
    }> = [];
    const userErrors: UserMutationError[] = [];
    const userEntityId = encodeGlobalIdByType(currentUserId, GlobalIdEntity.User);
    let shouldResolveUser = false;

    if (operations.profile) {
      const result = await this.userUpdateProfile({ input: operations.profile });
      const errors = result.userErrors as UserMutationError[];
      operationResults.push({
        type: UserOperationType.Profile,
        applied: errors.length === 0,
        entityId: errors.length === 0 ? userEntityId : null,
        revokedSessionCount: null,
        errors,
      });
      userErrors.push(...errors);
      shouldResolveUser ||= errors.length === 0;
    }

    if (operations.email) {
      const result = await this.userUpdateEmail({ input: operations.email });
      const errors = result.userErrors as UserMutationError[];
      operationResults.push({
        type: UserOperationType.Email,
        applied: errors.length === 0,
        entityId: errors.length === 0 ? userEntityId : null,
        revokedSessionCount: null,
        errors,
      });
      userErrors.push(...errors);
      shouldResolveUser ||= errors.length === 0;
    }

    if (operations.password) {
      const result = await this.userUpdatePassword({ input: operations.password });
      const errors = result.userErrors as UserMutationError[];
      operationResults.push({
        type: UserOperationType.Password,
        applied: result.success && errors.length === 0,
        entityId: null,
        revokedSessionCount: null,
        errors,
      });
      userErrors.push(...errors);
    }

    for (const operation of operations.sessions ?? []) {
      let revokedSessionCount = 0;
      let errors: UserMutationError[];
      if (operation.action === UserSessionOperationAction.RevokeAll) {
        const result = await this.sessionRevokeAll();
        revokedSessionCount = result.revokedCount;
        errors = result.userErrors as UserMutationError[];
      } else if (operation.sessionId) {
        const result = await this.sessionRevoke({ input: { sessionId: operation.sessionId } });
        revokedSessionCount = result.success ? 1 : 0;
        errors = result.userErrors as UserMutationError[];
      } else {
        errors = [
          {
            code: "REQUIRED_FIELD",
            message: "Session ID is required for REVOKE",
            field: ["operations", "sessions", "sessionId"],
          },
        ];
      }
      operationResults.push({
        type: UserOperationType.Session,
        applied: errors.length === 0,
        entityId: operation.sessionId ?? null,
        revokedSessionCount,
        errors,
      });
      userErrors.push(...errors);
    }

    if (operationResults.length === 0) {
      userErrors.push({
        code: "REQUIRED_FIELD",
        message: "At least one user update operation is required",
        field: ["operations"],
      });
    }

    return {
      user: shouldResolveUser ? await this.resolvers.user(currentUserId) : null,
      operationResults,
      userErrors,
    };
  }

  /**
   * Update user's profile (firstName, lastName, locale, avatar).
   * The workflow validates and links a new avatar before persisting its ID.
   */
  @ZodResolver(UserUpdateProfileInputSchema())
  async userUpdateProfile(args: { input: UserUpdateProfileInput }) {
    const { input } = args;
    const { currentUser, kernel } = this.$ctx;

    if (!currentUser?.id) {
      return {
        user: null,
        userErrors: [
          {
            code: "UNAUTHORIZED",
            message: "You must be logged in to update your profile",
            field: null,
          },
        ],
      };
    }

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

    const workflowInput: UserUpdateProfileWorkflowInput = {
      userId: currentUser.id,
      firstName: input.firstName ?? undefined,
      lastName: input.lastName ?? undefined,
      locale: input.locale ?? undefined,
      image: nextAvatarId,
      nextAvatarId,
      context: {
        requestId: this.$ctx.requestId,
        requestTimestamp: this.$ctx.requestTimestamp,
        userId: currentUser.id,
        organizationId: currentUser.id,
        projectId: currentUser.id,
        locale: input.locale ?? "en",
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
        organizationId: currentUser.id,
        actorId: currentUser.id,
        resourceId: currentUser.id,
        operation: "userUpdateProfile",
        content: input,
        requestTimestamp: this.$ctx.requestTimestamp,
        windowMs: 5_000,
      },
      {
        workflowContext: {
          authorization: {
            kind: "admin",
            subject: currentUser.id,
            organizationId: currentUser.id,
          },
        },
        queueName: IAM_AGGREGATE_MUTATIONS_QUEUE,
        enqueueOptions: { queuePartitionKey: `${currentUser.id}:user:${currentUser.id}` },
      },
    );

    return {
      user: result.userId ? await this.resolvers.user(result.userId) : null,
      userErrors: result.userErrors.map((e) => ({
        code: e.code,
        message: e.message,
        field: e.field ?? null,
      })),
    };
  }

  /**
   * Update the platform login email after password reauthentication.
   */
  @ZodResolver(UserUpdateEmailInputSchema())
  async userUpdateEmail(args: { input: UserUpdateEmailInput }) {
    const { input } = args;
    const { currentUser, kernel } = this.$ctx;

    if (!currentUser?.id) {
      return {
        user: null,
        userErrors: [
          {
            code: "UNAUTHORIZED",
            message: "You must be logged in to update your email",
            field: null,
          },
        ],
      };
    }

    const result = await kernel.runScript(UserUpdateEmailScript, {
      newEmail: input.newEmail,
      currentPassword: input.currentPassword,
    });

    return {
      user: result.userId ? await this.resolvers.user(result.userId) : null,
      userErrors: result.userErrors.map((e) => ({
        code: e.code,
        message: e.message,
        field: e.field ?? null,
      })),
    };
  }

  /**
   * Update user's password (requires current password).
   */
  @ZodResolver(UserUpdatePasswordInputSchema())
  async userUpdatePassword(args: { input: UserUpdatePasswordInput }) {
    const { input } = args;
    const { currentUser, kernel } = this.$ctx;

    if (!currentUser?.id) {
      return {
        success: false,
        userErrors: [
          {
            code: "UNAUTHORIZED",
            message: "You must be logged in to update your password",
            field: null,
          },
        ],
      };
    }

    const result = await kernel.runScript(UserUpdatePasswordScript, {
      currentPassword: input.currentPassword,
      newPassword: input.newPassword,
    });

    return {
      success: result.success,
      userErrors: result.userErrors.map((e) => ({
        code: e.code,
        message: e.message,
        field: e.field ?? null,
      })),
    };
  }

  /**
   * Revoke a specific session by ID.
   */
  @ZodResolver(SessionRevokeInputSchema())
  async sessionRevoke(args: { input: SessionRevokeInput }) {
    const { input } = args;
    const { currentUser, kernel } = this.$ctx;

    if (!currentUser?.id) {
      return {
        success: false,
        userErrors: [
          {
            code: "UNAUTHORIZED",
            message: "You must be logged in to revoke sessions",
            field: null,
          },
        ],
      };
    }

    // Decode the session ID from global ID
    const sessionId = decodeGlobalIdByType(input.sessionId, GlobalIdEntity.Session);

    // Prevent revoking current session
    if (currentUser.sessionId === sessionId) {
      return {
        success: false,
        userErrors: [
          {
            code: "INVALID_OPERATION",
            message: "Cannot revoke current session. Use sign out instead.",
            field: ["sessionId"],
          },
        ],
      };
    }

    const success = Boolean(
      await revokePlatformSessions(this.$ctx, {
        userId: currentUser.id,
        operation: "one",
        sessionId,
      }),
    );

    return {
      success,
      userErrors: success
        ? []
        : [
            {
              code: "REVOKE_FAILED",
              message: "Failed to revoke session",
              field: null,
            },
          ],
    };
  }

  /**
   * Revoke all sessions except the current one.
   */
  async sessionRevokeAll() {
    const { currentUser, kernel } = this.$ctx;

    if (!currentUser?.id) {
      return {
        revokedCount: 0,
        userErrors: [
          {
            code: "UNAUTHORIZED",
            message: "You must be logged in to revoke sessions",
            field: null,
          },
        ],
      };
    }

    if (!currentUser.sessionId) {
      return {
        revokedCount: 0,
        userErrors: [
          {
            code: "INVALID_SESSION",
            message: "Current session is not available",
            field: null,
          },
        ],
      };
    }

    const revokedCount = await revokePlatformSessions(this.$ctx, {
      userId: currentUser.id,
      operation: "other",
      sessionId: currentUser.sessionId,
    });

    return {
      revokedCount,
      userErrors: [],
    };
  }
}
