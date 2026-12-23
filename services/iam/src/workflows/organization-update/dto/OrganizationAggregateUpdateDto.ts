import type { UserError } from "@zaytra/service-runtime";
import type { IamOrganizationScriptContext } from "../../../kernel/types.js";
import type { MemberAccessRemoveParams } from "./MemberAccessRemoveDto.js";
import type { MemberInviteParams } from "./MemberInviteDto.js";
import type { MemberRemoveParams } from "./MemberRemoveDto.js";
import type { MemberRoleChangeParams } from "./MemberRoleChangeDto.js";
import type { OwnershipTransferParams } from "./OwnershipTransferDto.js";
import type { OrganizationUpdateWorkflowInput } from "./OrganizationUpdateWorkflowInput.js";
import type { GlobalIdEntity } from "@zaytra/graphql-global-id";

import type { OrganizationRolePosition } from "../../../authorization/organizationRole.js";

export type OrganizationUpdateOperation = (
  | OrganizationRolePosition
  | { readonly type: "fields"; readonly command: OrganizationUpdateWorkflowInput }
  | { readonly type: "ownership"; readonly command: OwnershipTransferParams }
  | { readonly type: "memberInvite"; readonly command: MemberInviteParams }
  | { readonly type: "memberRemove"; readonly command: MemberRemoveParams }
  | { readonly type: "memberAccessGrant"; readonly command: MemberRoleChangeParams }
  | { readonly type: "memberRoleChange"; readonly command: MemberRoleChangeParams }
  | { readonly type: "memberAccessRemove"; readonly command: MemberAccessRemoveParams }
) & { readonly fieldPath: readonly string[] };

export interface OrganizationAggregateUpdateWorkflowInput {
  readonly organizationId: string;
  readonly operations: readonly OrganizationUpdateOperation[];
  readonly context: IamOrganizationScriptContext;
}

export interface OrganizationUpdateOperationResult {
  readonly type: OrganizationUpdateOperation["type"];
  readonly applied: boolean;
  readonly entityId?: string;
  readonly role?: { readonly name: string; readonly domain: string };
  readonly memberId?: string;
  readonly assignment?: { readonly userId: string; readonly domain: string };
  readonly member?: {
    readonly id: string;
    readonly userId: string;
    readonly role: string;
    readonly domain: string;
    readonly organizationId: string;
  };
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
    readonly type:
      | GlobalIdEntity.Organization
      | GlobalIdEntity.Role
      | GlobalIdEntity.Member
      | GlobalIdEntity.User
      | "OrganizationMember";
    readonly id: string;
  };
  readonly changes: readonly OrganizationAuditChange[];
}

export interface OrganizationUpdateChanges {
  readonly applications?: readonly import("@zaytra/event-contracts").CommandApplicationFact[];
  readonly operations: readonly OrganizationAuditOperation[];
  readonly affectedUserIds: readonly string[];
}
