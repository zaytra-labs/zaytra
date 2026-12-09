import { BaseScript } from "../../kernel/BaseScript.js";
import type { UserUpdateEmailParams, UserUpdateEmailResult } from "./dto/UserUpdateEmailDto.js";

export class UserUpdateEmailScript extends BaseScript<
  UserUpdateEmailParams,
  UserUpdateEmailResult
> {
  protected async execute(params: UserUpdateEmailParams): Promise<UserUpdateEmailResult> {
    const currentUser = this.currentUser;
    return this.repository.user.updateCredentials(currentUser.id, currentUser.sessionId, {
      kind: "email",
      ...params,
    });
  }

  protected handleError(_error: unknown): UserUpdateEmailResult {
    return {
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
