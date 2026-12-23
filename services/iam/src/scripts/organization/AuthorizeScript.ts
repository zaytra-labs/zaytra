import { BaseScript } from "../../kernel/BaseScript.js";
import { authorize } from "../../services/authorize.js";
import type { AuthorizeParams, AuthorizeResult } from "./dto/AuthorizeDto.js";

export class AuthorizeScript extends BaseScript<AuthorizeParams, AuthorizeResult> {
  static readonly readOnly = true;

  protected async execute(params: AuthorizeParams): Promise<AuthorizeResult> {
    const [allowed] = await authorize(this.repository.authorization, params, [
      {
        userId: params.subject ?? "",
        domain: params.domain,
        resource: params.resource,
        action: params.action,
      },
    ]);
    return allowed
      ? { allowed: true }
      : {
          allowed: false,
          deniedReason: `User lacks ${params.action} permission on ${params.resource}`,
        };
  }

  protected handleError(error: unknown): never {
    throw error;
  }
}
