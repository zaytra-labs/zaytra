import type { WorkflowExecutionContext } from "@zaytra/service-runtime";

export const session = {
  sessionId: "session",
  mode: "TENANT",
  admittedAt: 1000,
  grant: {
    id: "018f8f6d-7980-7000-9000-000000000001",
    scopes: ["openid"],
    expiresAt: 4_102_444_800_000,
    expirySource: "grant",
  },
} as const;

export function tenantExecution(subject: string, organizationId: string, projectId?: string) {
  return {
    callerService: "iam",
    scope: { kind: "organization", instanceId: "test", organizationId, projectId },
    authorization: { ...session, kind: "tenant", subject, organizationId, projectId },
  } as const satisfies WorkflowExecutionContext;
}

export function accountExecution(subject: string, commandId: string) {
  return {
    callerService: "iam",
    scope: { kind: "instance", instanceId: "test" },
    authorization: { ...session, kind: "account", subject },
    commandId,
    requestHash: "profile:" + subject,
  } as const satisfies WorkflowExecutionContext;
}
