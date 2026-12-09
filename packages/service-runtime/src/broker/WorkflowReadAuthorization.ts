import type { WorkflowReadScope } from "./WorkflowAuthorization.js";
import { AuthorizationError } from "../decorators/Authorize.js";
export function assertWorkflowReadScope(
  attributes: Record<string, unknown> | undefined,
  scope: WorkflowReadScope,
): void {
  const identity = scope.authorization ?? scope.service;
  if (
    !attributes ||
    attributes.zaytraOperation !== scope.operation ||
    attributes.zaytraSourceService !== scope.sourceService ||
    (attributes.zaytraOrganizationId &&
      attributes.zaytraOrganizationId !== identity?.organizationId) ||
    (attributes.zaytraProjectId && attributes.zaytraProjectId !== identity?.projectId) ||
    (attributes.zaytraSubject && attributes.zaytraSubject !== scope.authorization?.subject)
  ) {
    throw new AuthorizationError(
      [{ code: "FORBIDDEN", message: "Workflow result scope mismatch", field: null }],
      "workflow",
      "read",
    );
  }
}
