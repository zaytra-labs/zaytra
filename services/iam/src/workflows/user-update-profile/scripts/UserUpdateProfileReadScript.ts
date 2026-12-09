import { BaseScript } from "../../../kernel/BaseScript.js";
import type { UserUpdateProfileReadResult } from "../dto/index.js";

export class UserUpdateProfileReadScript extends BaseScript<
  { readonly userId: string },
  UserUpdateProfileReadResult
> {
  protected async execute(input: {
    readonly userId: string;
  }): Promise<UserUpdateProfileReadResult> {
    const user = await this.repository.user.findById(input.userId);
    return { found: user !== null, avatarId: user?.image ?? null };
  }

  protected handleError(error: unknown): never {
    throw error;
  }
}
