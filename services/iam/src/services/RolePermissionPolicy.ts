import { Actions, type ResourceName, type Action } from "@zaytra/rbac";
import { AuthorizationError, type UserError } from "@zaytra/service-runtime";
import { domainOf, projectDomainId, scopeOf } from "../authorization/accessScope.js";
import { allowedAtBoth } from "../authorization/operationAccess.js";
import type { AuthorizationPolicy } from "../authorization/AuthorizationPolicy.js";
import type { RoleFact } from "../authorization/authorizationSnapshot.js";
import { declaredPermissions } from "../casbin/systemRoleGrants.js";
import type { ServiceContext } from "../context/types.js";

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
  readonly subject: string;
  readonly role: RoleFact;
  readonly field: readonly string[];
}

/** Validate the full declared set before asking the same policy that authorizes reads. */
export class RolePermissionPolicy {
  constructor(
    private readonly initial: AuthorizationPolicy,
    private readonly current: AuthorizationPolicy = initial,
  ) {}

  validateRoleGrant({ role, subject, field }: ValidateRoleGrantInput) {
    return this.validateRoleGrants(subject, [{ role, field }]);
  }

  validateRoleGrants(subject: string, grants: readonly Omit<ValidateRoleGrantInput, "subject">[]) {
    return this.validateSets(
      subject,
      grants.map(({ role, field }) => ({
        organizationId: role.scope.organizationId,
        subject,
        domain: domainOf(role.scope),
        permissions: declaredPermissions(this.current.catalog, role),
        fieldPrefix: field,
        requirePermissions: false,
        allowOrganizationProjectPermissions:
          role.isSystem && role.scope.kind === "org" && role.name === "admin",
      })),
      true,
    );
  }

  validate(input: ValidateRolePermissionsInput) {
    return this.validateSets(input.subject, [input], false);
  }

  private async validateSets(
    subject: string,
    sets: readonly ValidateRolePermissionsInput[],
    byRole: boolean,
  ) {
    const errors = sets.flatMap((input) =>
      this.inputErrors(input).map((error) =>
        byRole ? { ...error, field: [...input.fieldPrefix] } : error,
      ),
    );
    if (errors.length) {
      return errors;
    }
    const checks = sets.flatMap((input) =>
      input.permissions.map(({ resource, action }, i) => ({
        request: {
          scope: scopeOf(input.organizationId, input.domain),
          resource: resource as ResourceName,
          action: action as Action,
        },
        field: byRole ? [...input.fieldPrefix] : [...input.fieldPrefix, String(i)],
      })),
    );
    const allowed = await allowedAtBoth(
      this.initial,
      this.current,
      subject,
      checks.map((c) => c.request),
    );
    allowed.forEach((value, i) => {
      if (!value) {
        errors.push({
          code: "FORBIDDEN",
          message: "Cannot grant a permission that the initiator does not have",
          field: checks[i]!.field,
        });
      }
    });
    return errors;
  }

  private inputErrors(input: ValidateRolePermissionsInput): UserError[] {
    const { organizationId, subject, domain, permissions, fieldPrefix } = input;
    const errors: UserError[] = [];
    if (!organizationId || organizationId !== this.current.snapshot.organizationId) {
      return [invalid("Invalid organization ID", ["organizationId"])];
    }
    if (!subject.trim()) {
      return [{ code: "FORBIDDEN", message: "Role initiator is required", field: null }];
    }
    if (domain !== "org" && !projectDomainId(domain)) {
      return [invalid('Domain must be "org" or "project:<uuid>"', ["domain"])];
    }
    const scope = scopeOf(organizationId, domain);
    if (!this.current.ready(scope)) {
      return [invalid("Role domain is not available in this organization", ["domain"])];
    }
    if (input.requirePermissions && !permissions.length) {
      errors.push(invalid("At least one permission is required", [...fieldPrefix]));
    }
    const seen = new Set<string>();
    for (const [index, { resource, action }] of permissions.entries()) {
      const field = [...fieldPrefix, String(index)];
      const key = JSON.stringify([resource, action]);
      if (seen.has(key)) {
        errors.push(invalid("Duplicate role permission", field));
      }
      seen.add(key);
      const definition = this.current.catalog.findResource(resource);
      const inScope =
        resource.startsWith(`${scope.kind}.`) ||
        (scope.kind === "org" &&
          input.allowOrganizationProjectPermissions === true &&
          resource.startsWith("project."));
      if (!definition || !inScope) {
        errors.push(
          invalid("Permission resource is not valid for the role domain", [...field, "resource"]),
        );
      }
      if (
        !Actions.some((value) => action === value) ||
        (definition && !definition.actions.includes(action as Action))
      ) {
        errors.push(invalid("Invalid permission action", [...field, "action"]));
      }
    }
    return errors;
  }
}

function invalid(message: string, field: string[]): UserError {
  return { code: "INVALID_INPUT", message, field };
}

/** Resolve the actor only from the authorization identity persisted with the workflow. */
export function verifiedRoleActor(
  context: Pick<ServiceContext, "workflowAuthorization">,
  organizationId: string,
): string {
  const authorization = context.workflowAuthorization;
  if (
    !authorization ||
    authorization.kind !== "tenant" ||
    authorization.organizationId !== organizationId ||
    !authorization.subject?.trim()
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
