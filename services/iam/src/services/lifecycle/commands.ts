import { RetryableError } from "@zaytra/service-runtime";
import { sql } from "drizzle-orm";
import type { Kernel } from "../../kernel/Kernel.js";
import type { Database } from "../../infrastructure/db/database.js";
import { authorize } from "../../repositories/user/operatorAccess.js";
import {
  billingService,
  capability,
  lifecycleInput,
  commandKey,
  type Authority,
  type Change,
  type LifecycleInput,
  type LifecycleResult,
} from "./contracts.js";

export async function priorOutcome(db: Database, input: LifecycleInput) {
  const [row] = (
    await db.execute<{
      input_digest: string;
      outcome: LifecycleResult;
      settled: boolean;
    }>(sql`SELECT input_digest,outcome,settled FROM iam.lifecycle_command
    WHERE scoped_key=${input.scopedKey}`)
  ).rows;
  if (!row) {
    return;
  }
  if (row.input_digest !== input.digest) {
    return { error: "IDEMPOTENCY_CONFLICT" } as const;
  }
  if (!row.settled) {
    throw new RetryableError("Lifecycle publication is pending");
  }
  return row.outcome;
}

export function lifecycleIdentity(input: LifecycleInput) {
  return {
    source: "client" as const,
    apiKeyId: "lifecycle",
    clientKey: input.scopedKey,
    requestHash: input.digest,
  };
}

export async function submitLifecycle(
  kernel: Kernel,
  authority: Authority,
  change: Change,
  key: string,
): Promise<LifecycleResult> {
  if (!commandKey.safeParse(key).success) {
    return { error: "INVALID_INPUT" };
  }
  const tx = kernel.repository.txManager;
  if (authority.kind === "operator") {
    await tx.run(() => authorize(tx.getConnection(), authority, capability(change)));
  } else if (authority.kind === "integration") {
    if (
      !authority.service ||
      authority.service !== billingService() ||
      change.projectId ||
      (change.kind !== "setHold" && change.kind !== "clearHold")
    ) {
      throw Error("FORBIDDEN");
    }
  } else if (
    authority.organizationId !== change.organizationId ||
    change.kind !== "delete" ||
    !(await kernel.applicationTokenValidation.verifyWorkflowGrant(authority))
  ) {
    return { error: "FORBIDDEN" };
  }

  const input = lifecycleInput(kernel.workflow.instanceId, authority, change, key);
  // A compacted receipt takes precedence over retained DBOS history. Never enqueue a
  // second execution just to learn the outcome of an already settled command.
  const prior = await priorOutcome(tx.getConnection(), input);
  if (prior) {
    return prior;
  }
  const { organizationId: org, projectId } = change;
  const deletion = projectId ? "projectDelete" : "organizationDelete";
  const operation = change.kind === "delete" ? deletion : "tenantLifecycle";
  const partition = projectId ? org + ":project:" + projectId : org + ":organization:" + org;
  try {
    if (authority.kind === "integration") {
      return await kernel
        .getServices()
        .broker.runWorkflow<LifecycleResult, LifecycleInput>(
          "iam.dispatchHoldGlobal",
          input,
          lifecycleIdentity(input),
        );
    }
    return await kernel
      .getServices()
      .broker.runWorkflow<LifecycleResult, LifecycleInput>(
        "iam." + operation,
        input,
        lifecycleIdentity(input),
        { queueName: "aggregate_mutations", enqueueOptions: { queuePartitionKey: partition } },
      );
  } catch (error) {
    if (
      error &&
      typeof error === "object" &&
      "code" in error &&
      error.code === "IDEMPOTENCY_CONFLICT"
    ) {
      return { error: "IDEMPOTENCY_CONFLICT" };
    }
    throw error;
  }
}
