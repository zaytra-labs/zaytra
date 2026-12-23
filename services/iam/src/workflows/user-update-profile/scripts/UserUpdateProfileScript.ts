import {
  BaseScript,
  ZodSchema,
  Transactional,
  ValidationError,
} from "../../../kernel/BaseScript.js";
import {
  userUpdateProfileParamsSchema,
  type UserUpdateProfileParams,
  type UserUpdateProfileResult,
} from "../dto/UserUpdateProfileDto.js";

/**
 * UserUpdateProfileScript - Update a validated user's profile
 *
 * Updates the user's firstName, lastName, and avatar.
 * The user ID comes from the admitted account binding.
 */
export class UserUpdateProfileScript extends BaseScript<
  UserUpdateProfileParams,
  UserUpdateProfileResult
> {
  @Transactional()
  @ZodSchema(userUpdateProfileParamsSchema)
  protected async execute(params: UserUpdateProfileParams): Promise<UserUpdateProfileResult> {
    const { userId, firstName, lastName, locale, avatar } = params;

    const auth = this.context.workflowAuthorization;
    if (
      auth?.kind !== "account" ||
      auth.subject !== userId ||
      !(await this.repository.user.lockPlatformAccount(userId)) ||
      !(await this.services.applicationTokenValidation.verifyWorkflowGrant(auth))
    ) {
      return {
        userErrors: [
          { code: "UNAUTHENTICATED", message: "Verified platform user is required", field: null },
        ],
      };
    }

    // Check if there's anything to update
    if (
      firstName === undefined &&
      lastName === undefined &&
      locale === undefined &&
      avatar === undefined
    ) {
      return {
        userId,
        userErrors: [],
      };
    }

    const updateData = { firstName, lastName, locale, avatar };
    // Update the user profile
    const updated = await this.repository.user.updateProfile(userId, updateData);

    if (!updated) {
      return {
        userId: undefined,
        userErrors: [
          {
            code: "UPDATE_FAILED",
            message: "Failed to update profile",
            field: [],
          },
        ],
      };
    }

    return {
      userId: updated.id,
      userErrors: [],
    };
  }

  protected handleError(error: unknown): UserUpdateProfileResult {
    if (error instanceof ValidationError) {
      return {
        userId: undefined,
        userErrors: error.errors,
      };
    }

    throw error;
  }
}
