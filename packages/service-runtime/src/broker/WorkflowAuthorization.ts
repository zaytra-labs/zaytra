import type { EventScope } from "@zaytra/event-contracts";
import type { WorkflowDeclaration } from "@zaytra/service-config";
import {
  normalizeWorkflowExecutionContext,
  type WorkflowExecutionContext,
  type WorkflowServiceScope,
  type WorkflowStartOptions,
} from "@zaytra/workflow-runtime";
import type { AdminAuthorizationContext, AdminGrant } from "@zaytra/rbac";
import { AuthorizationError } from "../decorators/Authorize.js";

/** Verified request identity and non-secret session evidence. */
export type BrokerAdminContext = AdminAuthorizationContext & {
  readonly sessionId: string;
  readonly grant: AdminGrant;
};

/** The broker binds the deployment and caller. A service target alone has no user authority. */
export interface BrokerWorkflowStartOptions extends WorkflowStartOptions {
  /** A delayed occurrence cannot be admitted after a suspension elapsed. */
  readonly scheduledFor?: string;
  readonly adminContext?: BrokerAdminContext;
  readonly workflowContext?:
    | WorkflowExecutionContext
    | {
        readonly scope: {
          readonly kind: "organization";
          readonly organizationId: string;
          readonly projectId?: string;
        };
        readonly authorization?: never;
      };
}

export interface WorkflowReadScope {
  readonly operation: string;
  readonly sourceService: string;
  readonly scope: WorkflowServiceScope;
  readonly authorization?: {
    readonly kind: "account" | "tenant" | "operator";
    readonly subject: string;
  };
}

export function workflowDenied(
  code: "UNAUTHENTICATED" | "FORBIDDEN" | "TENANT_SUSPENDED",
  message: string,
) {
  // Only broker-authored admission diagnostics belong on the public error line.
  const denial = new AuthorizationError([{ code, message, field: null }], "workflow", "run");
  denial.message += `: ${message}`;
  return denial;
}

/** Derive authority from the verified envelope, never from workflow input or custom attributes. */
export function bindWorkflowExecution(
  instanceId: string,
  callerService: string,
  declaration: WorkflowDeclaration,
  options?: BrokerWorkflowStartOptions,
): WorkflowExecutionContext {
  const admin = options?.adminContext;
  const parent = options?.workflowContext;
  if (admin && parent) {
    throw workflowDenied(
      "FORBIDDEN",
      "Workflow start accepts either adminContext or workflowContext, not both",
    );
  }
  const access = declaration.serviceAccess;
  const kind = declaration.authorization ?? (access ? undefined : "tenant");
  const user = admin || parent?.authorization;
  if (
    kind === "operator" &&
    (admin ||
      callerService !== "iam" ||
      declaration.name !== "iam.operatorCommand" ||
      access ||
      declaration.policies.length ||
      !parent ||
      !("callerService" in parent) ||
      parent.callerService !== callerService ||
      parent.authorization?.kind !== "operator")
  ) {
    throw workflowDenied("FORBIDDEN", "Invalid operator workflow issuer");
  }
  if (user && !kind) {
    throw workflowDenied("FORBIDDEN", "Service-only workflow");
  }
  if (!user && !access) {
    throw workflowDenied("UNAUTHENTICATED", "Verified workflow authorization is required");
  }
  if (access && access.callers !== "registered" && !access.callers.includes(callerService)) {
    throw workflowDenied("FORBIDDEN", "Workflow caller is not allowed");
  }
  if (parent?.authorization && parent.authorization.kind !== kind) {
    throw workflowDenied("FORBIDDEN", "Inconsistent workflow authorization");
  }
  try {
    let scope: WorkflowServiceScope = { kind: "instance", instanceId };
    let authorization: WorkflowExecutionContext["authorization"];
    if (admin) {
      if (
        ("mode" in admin && admin.mode !== "TENANT") ||
        ("sub" in admin && admin.sub !== "user:" + admin.user.id) ||
        (admin.project &&
          (!admin.project.id?.trim() || admin.project.organizationId !== admin.organizationId)) ||
        (admin.organizationId !== null && !admin.organizationId?.trim())
      ) {
        throw new Error();
      }
      const session = {
        subject: admin.user.id,
        sessionId: admin.sessionId,
        mode: "TENANT" as const,
        admittedAt: Date.now(),
        grant: admin.grant,
      };
      if (kind === "account") {
        authorization = { ...session, kind };
      } else {
        if (!admin.organizationId) {
          throw new Error();
        }
        const target = {
          organizationId: admin.organizationId,
          ...(admin.project ? { projectId: admin.project.id } : {}),
        };
        scope = { kind: "organization", instanceId, ...target };
        authorization = { ...session, kind: "tenant", ...target };
      }
    } else if (parent) {
      if ("service" in parent || !parent.scope) {
        throw new Error();
      }
      if ("instanceId" in parent.scope) {
        const checked = normalizeWorkflowExecutionContext(
          parent as WorkflowExecutionContext,
          instanceId,
        );
        scope = checked.scope;
      } else {
        if (parent.authorization || parent.scope.kind !== "organization") {
          throw new Error();
        }
        scope = { ...parent.scope, instanceId };
      }
      authorization = parent.authorization;
    }
    const context = normalizeWorkflowExecutionContext(
      { callerService, scope, authorization },
      instanceId,
    );
    if (
      access &&
      access.scope !== "event" &&
      (access.scope === "instance"
        ? scope.kind !== "instance"
        : scope.kind !== "organization" || (access.scope === "project" && !scope.projectId))
    ) {
      throw new Error();
    }
    return context;
  } catch {
    throw workflowDenied("FORBIDDEN", "Invalid workflow authority or resource scope");
  }
}

/** A child preserves its parent. An independent publisher supplies just its organization. */
export function eventWorkflowContext(
  organizationId: string | EventScope,
  parent?: WorkflowExecutionContext,
): NonNullable<BrokerWorkflowStartOptions["workflowContext"]> {
  if (typeof organizationId === "object" && organizationId) {
    if (organizationId.scopeType === "organization") {
      return eventWorkflowContext(organizationId.scopeId, parent);
    }
    if (
      organizationId.scopeType !== "instance" ||
      !organizationId.scopeId?.trim() ||
      (parent &&
        (parent.scope.kind !== "instance" || parent.scope.instanceId !== organizationId.scopeId))
    ) {
      throw new Error("Event instance mismatch");
    }
    return (
      parent ?? {
        callerService: "events",
        scope: { kind: "instance", instanceId: organizationId.scopeId },
      }
    );
  }
  if (typeof organizationId !== "string" || !organizationId.trim()) {
    throw new Error("Event workflow requires an organization");
  }
  if (parent) {
    if (parent.scope.kind !== "organization" || parent.scope.organizationId !== organizationId) {
      throw new Error("Event organization does not match its workflow context");
    }
    return parent;
  }
  return Object.freeze({ scope: Object.freeze({ kind: "organization" as const, organizationId }) });
}
