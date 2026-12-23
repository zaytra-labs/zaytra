import { parseAdminGrant } from "@zaytra/rbac";
import type { WorkflowDeclaration } from "@zaytra/service-config";
import type {
  WorkflowAuthorizationContext,
  WorkflowExecutionContext,
  WorkflowServiceScope,
} from "./types.js";

function identifier(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.trim() === value;
}

function invalid(): never {
  throw new Error("Invalid workflow execution context");
}

/** Rebuild the allowlist at each trust boundary, including after DBOS deserialization. */
export function normalizeWorkflowExecutionContext(
  value: WorkflowExecutionContext,
  instanceId: string,
): WorkflowExecutionContext {
  if (
    !identifier(instanceId) ||
    !identifier(value?.callerService) ||
    "service" in value ||
    value.scope?.instanceId !== instanceId ||
    (value.commandId === undefined) !== (value.requestHash === undefined) ||
    (value.commandId !== undefined &&
      (!identifier(value.commandId) || !identifier(value.requestHash)))
  ) {
    invalid();
  }

  let scope: WorkflowServiceScope;
  if (value.scope.kind === "instance") {
    if ("organizationId" in value.scope || "projectId" in value.scope) {
      invalid();
    }
    scope = { kind: "instance", instanceId };
  } else if (value.scope.kind === "organization") {
    const { organizationId, projectId } = value.scope;
    if (!identifier(organizationId) || (projectId !== undefined && !identifier(projectId))) {
      invalid();
    }
    scope = {
      kind: "organization",
      instanceId,
      organizationId,
      ...(projectId ? { projectId } : {}),
    };
  } else {
    invalid();
  }

  const auth = value.authorization;
  let authorization: WorkflowAuthorizationContext | undefined;
  if (auth !== undefined) {
    if (
      !auth ||
      (auth.kind === "operator" ? auth.mode !== "OPERATOR" : auth.mode !== "TENANT") ||
      !identifier(auth.subject) ||
      !identifier(auth.sessionId) ||
      !Number.isSafeInteger(auth.admittedAt) ||
      auth.admittedAt <= 0 ||
      ("target" in auth &&
        (auth.kind !== "operator" ||
          !auth.target ||
          !identifier(auth.target.organizationId) ||
          (auth.target.projectId !== undefined && !identifier(auth.target.projectId)))) ||
      (auth.kind !== "operator" && "roleEpoch" in auth)
    ) {
      invalid();
    }
    const grant = parseAdminGrant(auth.grant);
    // Expiry gates fresh admission. Previously committed work may still require compensation.
    if (grant.expiresAt <= auth.admittedAt) {
      invalid();
    }
    const binding = {
      subject: auth.subject,
      sessionId: auth.sessionId,
      admittedAt: auth.admittedAt,
      grant,
    } as const;
    if (auth.kind === "operator") {
      if (
        value.callerService !== "iam" ||
        scope.kind !== "instance" ||
        "organizationId" in auth ||
        "projectId" in auth ||
        !Number.isSafeInteger(auth.roleEpoch) ||
        auth.roleEpoch < 1
      ) {
        invalid();
      }
      authorization = {
        ...binding,
        kind: "operator",
        mode: "OPERATOR",
        roleEpoch: auth.roleEpoch,
        ...(auth.target
          ? {
              target: Object.freeze({
                organizationId: auth.target.organizationId,
                ...(auth.target.projectId ? { projectId: auth.target.projectId } : {}),
              }),
            }
          : {}),
      };
    } else if (
      auth.kind === "account" &&
      scope.kind === "instance" &&
      !("organizationId" in auth) &&
      !("projectId" in auth)
    ) {
      authorization = { ...binding, mode: "TENANT", kind: "account" };
    } else if (
      auth.kind === "tenant" &&
      scope.kind === "organization" &&
      auth.organizationId === scope.organizationId &&
      auth.projectId === scope.projectId
    ) {
      authorization = {
        ...binding,
        kind: "tenant",
        mode: "TENANT",
        organizationId: scope.organizationId,
        ...(scope.projectId ? { projectId: scope.projectId } : {}),
      };
    } else {
      invalid();
    }
  }
  return Object.freeze({
    callerService: value.callerService,
    scope: Object.freeze(scope),
    ...(authorization ? { authorization: Object.freeze(authorization) } : {}),
    ...(value.commandId ? { commandId: value.commandId, requestHash: value.requestHash } : {}),
  });
}

/** Service grants never satisfy a tenant policy. Each operation names its permitted sources. */
export function workflowAccessAllowed(
  declaration: WorkflowDeclaration,
  execution: WorkflowExecutionContext,
  services: readonly { readonly service: string }[],
): boolean {
  const { callerService, scope, authorization } = execution;
  if (!services.some(({ service }) => service === callerService)) {
    return false;
  }
  const { serviceAccess } = declaration;
  if (authorization) {
    const kind = declaration.authorization ?? (serviceAccess ? undefined : "tenant");
    if (kind !== authorization.kind) {
      return false;
    }
    if (kind === "operator") {
      return (
        declaration.name === "iam.operatorCommand" &&
        callerService === "iam" &&
        scope.kind === "instance" &&
        !serviceAccess &&
        declaration.policies.length === 0
      );
    }
    if (!serviceAccess) {
      return true;
    }
  }
  if (
    !serviceAccess ||
    declaration.policies.length ||
    (serviceAccess.callers !== "registered" && !serviceAccess.callers.includes(callerService))
  ) {
    return false;
  }
  if (serviceAccess.scope === "event") {
    return declaration.name.startsWith("events.");
  }
  if (serviceAccess.scope === "instance") {
    return scope.kind === "instance";
  }
  return (
    scope.kind === "organization" &&
    (serviceAccess.scope === "organization" ||
      (serviceAccess.scope === "project" && !!scope.projectId))
  );
}

/** Only the workflow envelope names a scope. Nested business objects can name other resources. */
export function assertWorkflowInputScope(
  input: unknown,
  { scope, authorization }: WorkflowExecutionContext,
  declaration: WorkflowDeclaration,
): void {
  if (!input || typeof input !== "object") {
    return;
  }
  const root = input as Record<string, unknown>;
  const context =
    root.context && typeof root.context === "object"
      ? (root.context as Record<string, unknown>)
      : undefined;
  const organizationId = scope.kind === "organization" ? scope.organizationId : undefined;
  const projectId = scope.kind === "organization" ? scope.projectId : undefined;
  if (declaration.serviceAccess?.scope === "event") {
    const pair = root.scope as { scopeType?: unknown; scopeId?: unknown } | undefined;
    const matches = (value: typeof context) =>
      value &&
      (organizationId === undefined
        ? value.instanceId === scope.instanceId && value.organizationId === undefined
        : value.organizationId === organizationId && value.instanceId === undefined);
    if (declaration.name === "events.emit") {
      if (!matches(context) || pair !== undefined || root.eventRefs !== undefined) {
        invalid();
      }
    } else if (
      declaration.name === "events.deliver" ||
      declaration.name === "events.deliverAttempt"
    ) {
      if (
        pair !== undefined ||
        !Array.isArray(root.eventRefs) ||
        !root.eventRefs.length ||
        root.eventRefs.some((ref) => !matches(ref?.context))
      ) {
        invalid();
      }
    } else if (
      root.eventRefs !== undefined ||
      pair?.scopeType !== scope.kind ||
      pair.scopeId !== (organizationId ?? scope.instanceId)
    ) {
      invalid();
    }
  }
  for (const record of [root, context]) {
    if (!record) {
      continue;
    }
    if (
      (record.instanceId !== undefined && record.instanceId !== scope.instanceId) ||
      (record.organizationId !== undefined && record.organizationId !== organizationId) ||
      (record.projectId !== undefined &&
        record.projectId !== projectId &&
        // An organization command can name a project as its target without selecting it.
        !(
          record === root &&
          scope.kind === "organization" &&
          projectId === undefined &&
          identifier(record.projectId) &&
          declaration.policies.some(
            (policy) =>
              policy.domain === "org" &&
              policy.organizationPath === "organizationId" &&
              !policy.projectPath,
          )
        )) ||
      (authorization?.kind === "account" && record.userId !== undefined)
    ) {
      invalid();
    }
  }
  if (
    authorization &&
    ((context?.userId !== undefined && context.userId !== authorization.subject) ||
      (declaration.policies.some((policy) => policy.subjectPath === "userId") &&
        root.userId !== undefined &&
        root.userId !== authorization.subject))
  ) {
    invalid();
  }
}
