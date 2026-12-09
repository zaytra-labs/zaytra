import type { UserError } from "@zaytra/service-runtime";
import type { IamRunScriptContext } from "../../../kernel/types.js";
import type { MemberAccessRemoveParams } from "../../../scripts/organization/dto/MemberAccessRemoveDto.js";
import type { MemberInviteParams } from "../../../scripts/organization/dto/MemberInviteDto.js";
import type { MemberRemoveParams } from "../../../scripts/organization/dto/MemberRemoveDto.js";
import type { MemberRoleChangeParams } from "../../../scripts/organization/dto/MemberRoleChangeDto.js";
import type { OwnershipTransferParams } from "../../../scripts/organization/dto/OwnershipTransferDto.js";
import type { OrganizationUpdateWorkflowInput as OrganizationFieldsUpdateWorkflowInput } from "./OrganizationUpdateWorkflowInput.js";
import type { GlobalIdEntity } from "@zaytra/graphql-global-id";

export type OrganizationUpdateOperation = (
  | { readonly type: "fields"; readonly command: OrganizationFieldsUpdateWorkflowInput }
  | { readonly type: "ownership"; readonly command: OwnershipTransferParams }
  | { readonly type: "memberInvite"; readonly command: MemberInviteParams }
  | { readonly type: "memberRemove"; readonly command: MemberRemoveParams }
  | { readonly type: "memberRoleChange"; readonly command: MemberRoleChangeParams }
  | { readonly type: "memberAccessRemove"; readonly command: MemberAccessRemoveParams }
) & { readonly fieldPath: readonly string[] };

export interface OrganizationAggregateUpdateWorkflowInput {
  readonly organizationId: string;
  readonly operations: readonly OrganizationUpdateOperation[];
  readonly context: IamRunScriptContext;
}

export interface OrganizationUpdateOperationResult {
  readonly type: OrganizationUpdateOperation["type"];
  readonly applied: boolean;
  readonly entityId?: string;
  readonly member?: unknown;
  readonly errors: readonly UserError[];
}

export interface OrganizationAggregateUpdateWorkflowResult {
  readonly organization: { readonly id: string } | null;
  readonly operationResults: readonly OrganizationUpdateOperationResult[];
  readonly userErrors: readonly UserError[];
}

export type OrganizationAuditValue =
  { readonly state: "VISIBLE"; readonly value: unknown } | { readonly state: "OMITTED" };

export interface OrganizationAuditChange {
  readonly path: string;
  readonly kind: "SET" | "ADD" | "REMOVE";
  readonly before?: OrganizationAuditValue;
  readonly after?: OrganizationAuditValue;
}

export interface OrganizationAuditOperation {
  readonly position: number;
  readonly type: OrganizationUpdateOperation["type"];
  readonly action: "CREATE" | "UPDATE" | "DELETE" | "LINK" | "UNLINK";
  readonly target: {
    readonly type: GlobalIdEntity.Organization | GlobalIdEntity.Member | GlobalIdEntity.User;
    readonly id: string;
  };
  readonly changes: readonly OrganizationAuditChange[];
}

export interface OrganizationUpdateChanges {
  readonly operations: readonly OrganizationAuditOperation[];
  readonly affectedUserIds: readonly string[];
}
