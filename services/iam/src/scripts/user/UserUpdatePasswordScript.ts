import { BaseScript } from "../../kernel/BaseScript.js";
import type {
  UserUpdatePasswordParams,
  UserUpdatePasswordResult,
} from "./dto/UserUpdatePasswordDto.js";

export class UserUpdatePasswordScript extends BaseScript<
  UserUpdatePasswordParams,
  UserUpdatePasswordResult
> {
  protected async execute(params: UserUpdatePasswordParams): Promise<UserUpdatePasswordResult> {
    const currentUser = this.currentUser;
    return this.repository.user.updateCredentials(currentUser.id, currentUser.sessionId, {
      kind: "password",
      ...params,
    });
  }

  protected handleError(_error: unknown): UserUpdatePasswordResult {
    return {
      success: false,
      userErrors: [
        {
          code: "INTERNAL_ERROR",
          message: "An unexpected error occurred",
          field: null,
        },
      ],
    };
  }
}
