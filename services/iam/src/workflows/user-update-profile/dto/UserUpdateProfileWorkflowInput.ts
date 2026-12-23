import type { IamRequestContext } from "../../../kernel/types.js";
import type { UserUpdateProfileInput } from "./UserUpdateProfileDto.js";

export interface UserUpdateProfileWorkflowInput extends UserUpdateProfileInput {
  readonly context: IamRequestContext;
}
