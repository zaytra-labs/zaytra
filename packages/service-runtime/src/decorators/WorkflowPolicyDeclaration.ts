import type { WorkflowPolicyDeclaration } from "@zaytra/service-config";
import type { AuthorizeOptions } from "./Authorize.js";

const DECLARATION_KEYS = new Set([
  "resource",
  "action",
  "actionRule",
  "organizationPath",
  "projectPath",
  "subjectPath",
  "domain",
]);

/**
 * A data policy: only literals and only `WorkflowPolicyDeclaration` fields. The CLI carries such a policy
 * into the declaration, and workflow admission and execution check it the same way.
 */
export function isWorkflowPolicyDeclaration(options: object): options is WorkflowPolicyDeclaration {
  return Object.entries(options).every(
    ([key, value]) =>
      DECLARATION_KEYS.has(key) && (typeof value === "string" || value === undefined),
  );
}

function valueAt(input: unknown, path: string): unknown {
  let value = input;
  for (const key of path.split(".")) {
    if (!value || typeof value !== "object") {
      return undefined;
    }
    value = (value as Record<string, unknown>)[key];
  }
  return value;
}

function identity(input: unknown, path: string): string {
  const value = valueAt(input, path);
  if (typeof value !== "string" || !value.trim()) {
    throw new Error(`Missing workflow identity: ${path}`);
  }
  return value;
}

function actionFor(policy: WorkflowPolicyDeclaration, input: unknown): string {
  if (!policy.actionRule) {
    return policy.action;
  }
  if (policy.actionRule === "installation") {
    return valueAt(input, "operationType") === "UNINSTALL" ? "admin" : "write";
  }
  const operations = valueAt(input, "operations");
  if (!Array.isArray(operations)) {
    throw new Error("Workflow operations must be an array");
  }
  const admin = operations.some((operation: unknown) =>
    ["RECEIVER_TOKEN_ROTATE", "RECEIVER_TOKEN_REVOKE", "SECRET_SET"].includes(
      String(valueAt(operation, "type")),
    ),
  );
  return admin ? "admin" : "write";
}

/** A data policy in the form that `@Policy` evaluates: paths are read from the workflow input. */
export function authorizeOptionsFromDeclaration(
  policy: WorkflowPolicyDeclaration,
): AuthorizeOptions<unknown, object> {
  return {
    resource: policy.resource,
    action: (_self: object, input: unknown) => actionFor(policy, input),
    ...(policy.organizationPath
      ? {
          organizationId: (_self: object, input: unknown) =>
            identity(input, policy.organizationPath!),
        }
      : {}),
    ...(policy.subjectPath
      ? { subject: (_self: object, input: unknown) => identity(input, policy.subjectPath!) }
      : {}),
    ...(policy.domain ? { domain: policy.domain } : {}),
    // A project read from the input takes precedence over the fixed domain.
    ...(policy.projectPath
      ? {
          domain: (_self: object, input: unknown) =>
            `project:${identity(input, policy.projectPath!)}`,
        }
      : {}),
  } as AuthorizeOptions<unknown, object>;
}
