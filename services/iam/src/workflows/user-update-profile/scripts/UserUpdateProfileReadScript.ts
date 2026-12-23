import { BaseScript } from "../../../kernel/BaseScript.js";
import type { UserUpdateProfileReadResult } from "../dto/index.js";

export class UserUpdateProfileReadScript extends BaseScript<
  { readonly userId: string },
  UserUpdateProfileReadResult
> {
  protected async execute(input: {
    readonly userId: string;
  }): Promise<UserUpdateProfileReadResult> {
    return this.repository.user.findProfileAvatar(input.userId);
  }

  protected handleError(error: unknown): never {
    throw error;
  }
}
