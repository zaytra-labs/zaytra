import { GlobalIdEntity } from "@zaytra/graphql-global-id";
import { type AppliedPosition } from "../../services/organizationCommand.js";
import type {
  OrganizationAuditChange,
  OrganizationAuditOperation,
  OrganizationUpdateOperation,
  OrganizationUpdateOperationResult,
  OrganizationUpdateReadResult,
  OrganizationUpdateResult,
} from "./dto/index.js";

import type { OrganizationUpdateStepResult } from "./organizationUpdateTypes.js";

const roleAudit = {
  roleCreate: { action: "CREATE", kind: "ADD", eventType: "roleCreated" },
  roleUpdate: { action: "UPDATE", kind: "SET", eventType: "roleUpdated" },
  roleDelete: { action: "DELETE", kind: "REMOVE", eventType: "roleDeleted" },
} as const;

export function roleEvent(type: OrganizationAuditOperation["type"]) {
  if (type !== "roleCreate" && type !== "roleUpdate" && type !== "roleDelete") {
    throw new Error("Unexpected role operation");
  }
  return roleAudit[type];
}

export function recorded(
  operation: OrganizationUpdateOperation,
  position: number,
  result: AppliedPosition,
): OrganizationUpdateStepResult {
  const { applied, member, entityId, affectedUserIds } = result;
  if (!applied) {
    return noOp(operation, member);
  }
  if (!entityId) {
    throw new Error("Missing organization operation identity");
  }
  let audit: OrganizationAuditOperation;
  if (operation.type === "fields") {
    if (!result.before || !result.organization) {
      throw new Error("Missing organization profile change");
    }
    audit = fieldsAuditOperation(
      operation,
      position,
      { found: true, ...result.before },
      { organization: result.organization, userErrors: [] },
    );
  } else if (operation.type === "ownership") {
    audit = ownershipAuditOperation(operation, position);
  } else if (
    operation.type === "roleCreate" ||
    operation.type === "roleUpdate" ||
    operation.type === "roleDelete"
  ) {
    const { action, kind } = roleAudit[operation.type];
    if (!result.roleChanges?.length) {
      throw new Error("Missing role change");
    }
    audit = {
      position,
      action,
      type: operation.type,
      target: { type: GlobalIdEntity.Role, id: entityId },
      changes: result.roleChanges.map((path) => ({ path, kind })),
    };
  } else {
    audit = memberAuditOperation(operation, position, entityId, result.previousRole);
  }
  return appliedOperation(operation, entityId, member, audit, affectedUserIds);
}

function appliedOperation(
  operation: OrganizationUpdateOperation,
  entityId: string,
  member: OrganizationUpdateOperationResult["member"],
  auditOperation: OrganizationAuditOperation,
  affectedUserIds: readonly string[],
): OrganizationUpdateStepResult {
  return {
    result: { type: operation.type, applied: true, entityId, member, errors: [] },
    changes: { operations: [auditOperation], affectedUserIds },
  };
}

function noOp(
  operation: OrganizationUpdateOperation,
  member?: OrganizationUpdateOperationResult["member"],
): OrganizationUpdateStepResult {
  return {
    result: { type: operation.type, applied: false, entityId: member?.id, member, errors: [] },
    changes: null,
  };
}

function fieldsAuditOperation(
  operation: Extract<OrganizationUpdateOperation, { readonly type: "fields" }>,
  position: number,
  before: OrganizationUpdateReadResult,
  result: OrganizationUpdateResult,
): OrganizationAuditOperation {
  const organization = result.organization!;
  const changes: OrganizationAuditChange[] = [];
  if (before.name !== organization.name) {
    changes.push({
      path: "name",
      kind: "SET",
      before: visible(before.name),
      after: visible(organization.name),
    });
  }
  if (before.displayName !== organization.displayName) {
    changes.push({
      path: "displayName",
      kind: "SET",
      before: visible(before.displayName),
      after: visible(organization.displayName),
    });
  }
  if (before.logoId !== organization.logoId) {
    changes.push({ path: "logoId", kind: "SET", before: omitted(), after: omitted() });
  }
  return {
    position,
    type: operation.type,
    action: "UPDATE",
    target: { type: GlobalIdEntity.Organization, id: operation.command.organizationId },
    changes,
  };
}

function ownershipAuditOperation(
  operation: Extract<OrganizationUpdateOperation, { readonly type: "ownership" }>,
  position: number,
): OrganizationAuditOperation {
  return {
    position,
    type: operation.type,
    action: "UPDATE",
    target: { type: GlobalIdEntity.User, id: operation.command.newOwnerId },
    changes: [{ path: "ownerId", kind: "SET", before: omitted(), after: omitted() }],
  };
}

function memberAuditOperation(
  operation: Exclude<
    OrganizationUpdateOperation,
    { readonly type: "fields" | "ownership" | "roleCreate" | "roleDelete" | "roleUpdate" }
  >,
  position: number,
  entityId: string,
  beforeRole?: string,
): OrganizationAuditOperation {
  switch (operation.type) {
    case "memberInvite":
      return {
        position,
        type: operation.type,
        action: "CREATE",
        target: { type: "OrganizationMember", id: entityId },
        changes: operation.command.roles.map(({ domain, role }) => ({
          path: `members.role.${domain}`,
          kind: "ADD",
          after: visible(role),
        })),
      };
    case "memberRemove":
      return {
        position,
        type: operation.type,
        action: "DELETE",
        target: { type: "OrganizationMember", id: entityId },
        changes: [{ path: "members", kind: "REMOVE", before: omitted() }],
      };
    case "memberAccessGrant":
      return {
        position,
        type: operation.type,
        action: "LINK",
        target: { type: GlobalIdEntity.Member, id: entityId },
        changes: [
          {
            path: `members.role.${operation.command.domain}`,
            kind: "ADD",
            after: visible(operation.command.role),
          },
        ],
      };
    case "memberRoleChange":
      return {
        position,
        type: operation.type,
        action: "UPDATE",
        target: { type: GlobalIdEntity.Member, id: entityId },
        changes: [
          {
            path: `members.role.${operation.command.domain}`,
            kind: "SET",
            ...(beforeRole === undefined ? {} : { before: visible(beforeRole) }),
            after: visible(operation.command.role),
          },
        ],
      };
    case "memberAccessRemove":
      return {
        position,
        type: operation.type,
        action: "UNLINK",
        target: { type: GlobalIdEntity.Member, id: entityId },
        changes: [
          {
            path: "members.access",
            kind: "REMOVE",
            before: visible(operation.command.domain),
          },
        ],
      };
  }
  return assertNever(operation);
}

function visible(value: unknown) {
  return { state: "VISIBLE" as const, value };
}

function omitted() {
  return { state: "OMITTED" as const };
}

function assertNever(_value: never): never {
  throw new Error("Unsupported organization update operation");
}
