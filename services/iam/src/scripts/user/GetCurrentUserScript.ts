import { BaseScript } from "../../kernel/BaseScript.js";
import type { GetCurrentUserParams, GetCurrentUserResult } from "./dto/GetCurrentUserDto.js";

export class GetCurrentUserScript extends BaseScript<GetCurrentUserParams, GetCurrentUserResult> {
  protected async execute(params: GetCurrentUserParams): Promise<GetCurrentUserResult> {
    const { accessToken } = params;

    const token =
      await this.services.applicationTokenValidation.validateAdminAccessToken(accessToken);
    if (token.status === "unavailable") {
      return {
        user: null,
        userErrors: [
          { code: "AUTH_UNAVAILABLE", message: "Authentication unavailable", field: null },
        ],
      };
    }
    const user =
      token.status === "active"
        ? await this.repository.user.findById(token.userId, { cache: "no-store" })
        : null;
    return {
      user,
      userErrors: user
        ? []
        : [{ code: "UNAUTHORIZED", message: "Invalid or expired token", field: null }],
    };
  }

  protected handleError(_error: unknown): GetCurrentUserResult {
    return {
      user: null,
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
