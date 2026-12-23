import { sql } from "drizzle-orm";
import type { AdminContextClaims } from "@zaytra/request-context";
import type { Kernel } from "../../kernel/Kernel.js";
import { organizationContext } from "./organizationContext.js";
import { priorOutcome, submitLifecycle } from "../../services/lifecycle/commands.js";
import {
  lifecycleInput,
  projectDeletionLookup,
  commandKey,
  type Change,
  type Authority,
} from "../../services/lifecycle/contracts.js";
import { encodeGlobalIdByType } from "@zaytra/graphql-global-id";
import type { LifecycleResult } from "../../services/lifecycle/contracts.js";

export function deletionPayload(
  result: LifecycleResult,
  field: "organizationId" | "projectId",
  id: string,
) {
  const { error, ...outcome } = result;
  const message = {
    FORBIDDEN: "Deletion is not permitted",
    NOT_FOUND: "Resource not found",
    INVALID_HANDLE: "Enter the exact organization handle",
    INVALID_INPUT: "A command key is required",
    ALREADY_PENDING: "Deletion has already been requested",
    TENANT_SUSPENDED: "Access is suspended",
    PARENT_CLOSED: "The organization is closed",
    EXPIRED: "The recovery period has ended",
    NOT_PENDING: "No open deletion request",
    IDEMPOTENCY_CONFLICT: "This command key was already used for a different request",
  };
  let errorField: string = field;
  if (error === "INVALID_HANDLE") {
    errorField = "handle";
  } else if (error === "INVALID_INPUT" || error === "IDEMPOTENCY_CONFLICT") {
    errorField = "commandKey";
  }
  return {
    ...outcome,
    [field]: error ? null : id,
    requestId: result.requestId ? encodeGlobalIdByType(result.requestId, "DeletionRequest") : null,
    userErrors: error
      ? [
          {
            code: error,
            message: message[error],
            field: [errorField],
          },
        ]
      : [],
  };
}

export async function replayProjectDeletion(
  kernel: Kernel,
  context: AdminContextClaims,
  projectId: string,
  key: string,
): Promise<LifecycleResult> {
  const parsed = commandKey.safeParse(key);
  if (!parsed.success) {
    return { error: "INVALID_INPUT" };
  }
  const lookup = projectDeletionLookup(
    kernel.workflow.instanceId,
    context.user.id,
    projectId,
    parsed.data,
  );
  const db = kernel.repository.txManager.getConnection();
  const [receipt] = (
    await db.execute<{ organization_id: string }>(sql`
    SELECT organization_id FROM iam.lifecycle_command
    WHERE account_lookup=${lookup} AND project_id=${projectId}`)
  ).rows;
  if (!receipt) {
    return { error: "FORBIDDEN" };
  }
  return tenantDelete(
    kernel,
    context,
    {
      kind: "delete",
      projectId,
      organizationId: receipt.organization_id,
    },
    parsed.data,
  );
}

export async function tenantDelete(
  kernel: Kernel,
  context: AdminContextClaims | undefined,
  change: Extract<Change, { kind: "delete" }>,
  key: string,
): Promise<LifecycleResult> {
  if (!context || ("mode" in context && context.mode !== "TENANT")) {
    return { error: "FORBIDDEN" };
  }
  if (!commandKey.safeParse(key).success) {
    return { error: "INVALID_INPUT" };
  }
  const authority: Authority = {
    kind: "tenant",
    mode: "TENANT",
    subject: context.user.id,
    organizationId: change.organizationId,
    sessionId: context.sessionId,
    grant: context.grant,
    admittedAt: Date.now(),
  };
  if (context.organizationId === null && !context.project) {
    // A caller whose selection was closed can read only their own settled receipt.
    // No queue, new write or grant is available through the account route.
    if (!(await kernel.applicationTokenValidation.verifyWorkflowGrant(authority))) {
      return { error: "FORBIDDEN" };
    }
    const prior = await priorOutcome(
      kernel.repository.txManager.getConnection(),
      lifecycleInput(kernel.workflow.instanceId, authority, change, key),
    );
    return prior ?? { error: "FORBIDDEN" };
  }
  if (!organizationContext(context, change.organizationId)) {
    return { error: "FORBIDDEN" };
  }
  return submitLifecycle(kernel, authority, change, key);
}
