import type { WorkflowReadScope } from "./WorkflowAuthorization.js";
import { AuthorizationError } from "../decorators/Authorize.js";

export function assertWorkflowReadScope(
  attributes: Record<string, unknown> | undefined,
  read: WorkflowReadScope,
  instanceId: string,
): void {
  const scope = read.scope;
  const tenant = scope?.kind === "organization" ? scope : undefined;
  const operator =
    !tenant && read.operation === "iam.operatorCommand" && read.sourceService === "iam";
  const nonTenantKind = operator ? "operator" : "account";
  if (
    !attributes ||
    !instanceId ||
    scope?.instanceId !== instanceId ||
    (scope.kind === "instance"
      ? "organizationId" in scope || "projectId" in scope
      : scope.kind !== "organization" ||
        !scope.organizationId?.trim() ||
        (scope.projectId !== undefined && !scope.projectId?.trim())) ||
    (read.authorization !== undefined &&
      (!read.authorization?.subject?.trim() ||
        read.authorization.kind !== (tenant ? "tenant" : nonTenantKind))) ||
    attributes.zaytraOperation !== read.operation ||
    attributes.zaytraSourceService !== read.sourceService ||
    attributes.zaytraInstanceId !== instanceId ||
    attributes.zaytraScope !== scope.kind ||
    attributes.zaytraOrganizationId !== tenant?.organizationId ||
    attributes.zaytraProjectId !== tenant?.projectId ||
    attributes.zaytraAuthorization !== read.authorization?.kind ||
    attributes.zaytraSubject !== read.authorization?.subject
  ) {
    throw new AuthorizationError(
      [{ code: "FORBIDDEN", message: "Workflow result scope mismatch", field: null }],
      "workflow",
      "read",
    );
  }
}
