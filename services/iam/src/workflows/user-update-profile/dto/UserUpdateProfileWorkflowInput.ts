import type { IamRunScriptContext } from "../../../kernel/types.js";
import type { UserUpdateProfileParams } from "./UserUpdateProfileDto.js";

export interface UserUpdateProfileWorkflowInput extends UserUpdateProfileParams {
  readonly nextAvatarId?: string | null;
  readonly context: IamRunScriptContext;
}
