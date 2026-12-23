import type { WorkflowAuthorizationContext } from "@zaytra/service-runtime";
import type {
  OwnerRequest,
  OwnershipRefusal,
} from "../../../repositories/organization/ownership.js";
export type OwnershipReply =
  { readonly id: string } | { readonly rejection: OwnershipRefusal["code"] };
export type OwnershipInput = {
  readonly auth: WorkflowAuthorizationContext;
  readonly request: OwnerRequest;
};
