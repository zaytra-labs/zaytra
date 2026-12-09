import type { WorkflowExecutionContext, WorkflowStartOptions } from "@zaytra/workflow-runtime";
import type { AdminAuthorizationContext } from "@zaytra/rbac";

/**
 * Structural authorization subset of request-context's
 * ResolvedAdminAccessContext. Keeping the contract structural avoids a
 * request-context <-> service-runtime package cycle.
 */
export type BrokerAdminContext = AdminAuthorizationContext;

/**
 * Broker-only options for starting DBOS workflows.
 *
 * adminContext is used only for the root preflight and is stripped before the
 * DBOS call. workflowContext is the minimal durable context explicitly
 * forwarded by a parent workflow.
 */
export interface BrokerWorkflowStartOptions extends WorkflowStartOptions {
  readonly adminContext?: BrokerAdminContext;
  readonly workflowContext?: WorkflowExecutionContext;
}

export interface WorkflowReadScope {
  readonly operation: string;
  readonly sourceService: string;
  readonly authorization?: WorkflowExecutionContext["authorization"];
  readonly service?: WorkflowExecutionContext["service"];
}

/** Preserve the parent identity or explicitly scope a background event to its organization. */
export function eventWorkflowContext(
  organizationId: string,
  parent?: WorkflowExecutionContext,
): WorkflowExecutionContext {
  if (typeof organizationId !== "string" || !organizationId.trim()) {
    throw new Error("Event workflow requires an organization");
  }
  if (parent) {
    const identity = parent.authorization ?? parent.service;
    if (!identity || identity.organizationId !== organizationId) {
      throw new Error("Event organization does not match its workflow context");
    }
    return parent;
  }
  return Object.freeze({ service: Object.freeze({ organizationId }) });
}
