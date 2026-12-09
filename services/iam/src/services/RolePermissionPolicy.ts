import { Actions, findResource } from "@zaytra/rbac";
import { AuthorizationError, type UserError } from "@zaytra/service-runtime";
import type { Domain } from "../casbin/CasbinService.js";
import type { ServiceContext } from "../context/types.js";
import type { Repository } from "../repositories/Repository.js";

export interface RolePermissionGrant {
  readonly resource: string;
  readonly action: string;
}

interface ValidateRolePermissionsInput {
  readonly organizationId: string;
  readonly subject: string;
  readonly domain: string;
  readonly permissions: readonly RolePermissionGrant[];
  readonly fieldPrefix: readonly string[];
  readonly requirePermissions: boolean;
  readonly allowOrganizationProjectPermissions?: boolean;
}

interface ValidateRoleGrantInput {
  readonly organizationId: string;
  readonly subject: string;
  readonly domain: string;
  readonly roleName: string;
  readonly field: readonly string[];
}

/** Shared domain policy for custom-role scope and delegation checks. */
export class RolePermissionPolicy {
  constructor(private readonly repository: Repository) {}

  async validateRoleGrant(input: ValidateRoleGrantInput): Promise<readonly UserError[]> {
    const [role, policies] = await Promise.all([
      this.repository.organization.findRole(input.organizationId, input.domain, input.roleName),
      this.repository.casbin.getPersistedPoliciesForRoleInDomain(
        input.organizationId,
        input.roleName,
        input.domain as Domain,
      ),
    ]);
    const errors = await this.validate({
      organizationId: input.organizationId,
      subject: input.subject,
      domain: input.domain,
      permissions: policies,
      fieldPrefix: input.field,
      requirePermissions: false,
      allowOrganizationProjectPermissions:
        role?.isSystem === true && role.domain === "org" && role.name === "admin",
    });
    return errors.map((error) => ({
      code: error.code,
      message: error.message,
      field: [...input.field],
    }));
  }

  async validate(input: ValidateRolePermissionsInput): Promise<readonly UserError[]> {
    const errors: UserError[] = [];
    const validOrganizationId = isUuid(input.organizationId);
    if (!validOrganizationId) {
      errors.push(invalid("Invalid organization ID", ["organizationId"]));
    }
    if (!input.subject.trim()) {
      errors.push({ code: "FORBIDDEN", message: "Role initiator is required", field: null });
    }

    const domainKind = domainType(input.domain);
    if (!domainKind) {
      errors.push(invalid('Domain must be "org" or "project:<uuid>"', ["domain"]));
    } else if (domainKind === "project" && validOrganizationId) {
      const roles = await this.repository.organization.getRolesByDomain(
        input.organizationId,
        input.domain,
      );
      if (!roles.some(({ isSystem }) => isSystem)) {
        errors.push(invalid("Project domain is not provisioned for this organization", ["domain"]));
      }
    }

    if (input.requirePermissions && input.permissions.length === 0) {
      errors.push(invalid("At least one permission is required", [...input.fieldPrefix]));
    }

    const seen = new Set<string>();
    for (const [index, permission] of input.permissions.entries()) {
      const field = [...input.fieldPrefix, String(index)];
      const key = `${permission.resource}:${permission.action}`;
      if (seen.has(key)) {
        errors.push(invalid("Duplicate role permission", field));
      }
      seen.add(key);

      const validResource =
        findResource(permission.resource) !== undefined &&
        (domainKind === "org"
          ? permission.resource.startsWith("org.") ||
            (input.allowOrganizationProjectPermissions === true &&
              permission.resource.startsWith("project."))
          : domainKind === "project"
            ? permission.resource.startsWith("project.")
            : false);
      if (!validResource) {
        errors.push(
          invalid("Permission resource is not valid for the role domain", [...field, "resource"]),
        );
      }
      if (!(Actions as readonly string[]).includes(permission.action)) {
        errors.push(invalid("Invalid permission action", [...field, "action"]));
      }
    }

    if (errors.length > 0 || input.permissions.length === 0) {
      return errors;
    }

    const siteAdminUserIds = await this.repository.user.findAdminUserIdsForUpdate([input.subject]);
    if (siteAdminUserIds.includes(input.subject)) {
      return [];
    }

    const actorMember = await this.repository.organization.findMemberForUpdate(
      input.organizationId,
      input.subject,
    );
    if (actorMember?.isOwner) {
      return [];
    }
    if (!actorMember) {
      return forbiddenDelegationErrors(input);
    }

    const initialOrganizationAssignment = await this.repository.organization.findUserRole(
      input.organizationId,
      input.subject,
      "org",
    );
    const initialDomainAssignment =
      input.domain === "org"
        ? initialOrganizationAssignment
        : await this.repository.organization.findUserRole(
            input.organizationId,
            input.subject,
            input.domain,
          );
    const lockedRoles = await this.repository.organization.findRolesByIdsForUpdate(
      input.organizationId,
      [initialOrganizationAssignment, initialDomainAssignment].flatMap((assignment) =>
        assignment ? [assignment.roleId] : [],
      ),
    );
    const lockedOrganizationAssignment = await this.repository.organization.findUserRoleForUpdate(
      input.organizationId,
      input.subject,
      "org",
    );
    const lockedDomainAssignment =
      input.domain === "org"
        ? lockedOrganizationAssignment
        : await this.repository.organization.findUserRoleForUpdate(
            input.organizationId,
            input.subject,
            input.domain,
          );
    if (
      lockedOrganizationAssignment?.roleId !== initialOrganizationAssignment?.roleId ||
      lockedDomainAssignment?.roleId !== initialDomainAssignment?.roleId
    ) {
      throw new Error("Role initiator authority changed concurrently");
    }

    const assignment = lockedDomainAssignment;
    const organizationAssignment = lockedOrganizationAssignment;

    const actorRole = assignment
      ? (lockedRoles.find((role) => role.id === assignment.roleId) ?? null)
      : null;
    const domainPolicies =
      actorRole && actorRole.domain === input.domain
        ? await this.repository.casbin.getPersistedPoliciesForRoleInDomain(
            input.organizationId,
            actorRole.name,
            input.domain as Domain,
          )
        : [];
    const organizationRole = organizationAssignment
      ? (lockedRoles.find((role) => role.id === organizationAssignment.roleId) ?? null)
      : null;
    const organizationPolicies =
      organizationRole?.domain === "org" &&
      organizationRole.isSystem &&
      organizationRole.name === "admin"
        ? await this.repository.casbin.getPersistedPoliciesForRoleInDomain(
            input.organizationId,
            organizationRole.name,
            "org",
          )
        : [];
    const actorPolicies = [...domainPolicies, ...organizationPolicies];

    input.permissions.forEach((permission, index) => {
      const allowed = actorPolicies.some(
        (actorPermission) =>
          actorPermission.resource === permission.resource &&
          actionLevel(actorPermission.action) >= actionLevel(permission.action),
      );
      if (!allowed) {
        errors.push({
          code: "FORBIDDEN",
          message: "Cannot grant a permission that the initiator does not have",
          field: [...input.fieldPrefix, String(index)],
        });
      }
    });
    return errors;
  }
}

/** Resolve the actor only from the authorization identity persisted with the workflow. */
export function verifiedRoleActor(
  context: Pick<ServiceContext, "workflowAuthorization">,
  organizationId: string,
): string {
  const authorization = context.workflowAuthorization;
  if (
    !authorization ||
    authorization.kind !== "admin" ||
    authorization.organizationId !== organizationId ||
    !authorization.subject.trim()
  ) {
    throw new AuthorizationError(
      [
        {
          code: "UNAUTHENTICATED",
          message: "Verified workflow actor is required",
          field: null,
        },
      ],
      "workflow",
      "run",
    );
  }
  return authorization.subject;
}

function domainType(domain: string): "org" | "project" | null {
  if (domain === "org") {
    return "org";
  }
  return /^project:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(domain)
    ? "project"
    : null;
}

function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}

function invalid(message: string, field: string[]): UserError {
  return { code: "INVALID_INPUT", message, field };
}

function forbiddenDelegationErrors(input: ValidateRolePermissionsInput): UserError[] {
  return input.permissions.map((_permission, index) => ({
    code: "FORBIDDEN",
    message: "Cannot grant a permission that the initiator does not have",
    field: [...input.fieldPrefix, String(index)],
  }));
}

function actionLevel(action: string): number {
  return action === "admin" ? 3 : action === "write" ? 2 : action === "read" ? 1 : 0;
}
