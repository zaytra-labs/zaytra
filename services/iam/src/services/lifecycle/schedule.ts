import { sql } from "drizzle-orm";
import type { Kernel } from "../../kernel/Kernel.js";
import { dueRequests } from "./purge.js";

// Multiple schedulers can share a page. An unavailable target cannot starve the
// rest of the scan, and the next scan uses the same durable command identity.
export async function schedulePurges(kernel: Kernel) {
  let after: string | undefined;
  let failed = false;
  const db = kernel.repository.txManager.getConnection();
  for (;;) {
    const page = await dueRequests(db, after);
    for (const job of page) {
      try {
        await kernel.getServices().broker.startWorkflow(
          "iam.purgeTenant",
          { job },
          {
            source: "content",
            operation: "purgeTenant",
            resourceId: job.requestId,
            content: job,
            onFailed: "restart",
          },
        );
      } catch {
        failed = true;
      }
    }
    if (page.length < 100) {
      break;
    }
    after = page.at(-1)!.requestId;
  }
  if (failed) {
    throw Error("Some purge jobs were not dispatched");
  }
}

// DBOS owns active executions. Recover only a terminal failure or expired workflow history.
export async function recoverPublications(kernel: Kernel) {
  const db = kernel.repository.txManager.getConnection();
  let after = "";
  const failures: unknown[] = [];
  for (;;) {
    const page = (
      await db.execute<{ commandId: string; requestHash: string }>(sql`
      SELECT c.command_id AS "commandId", r.input_hash AS "requestHash"
      FROM iam.lifecycle_command c JOIN iam.command_result r USING(command_id)
      WHERE NOT c.settled AND r.operation='lifecycle' AND c.command_id>${after}
      ORDER BY c.command_id LIMIT 100`)
    ).rows;
    for (const original of page) {
      after = original.commandId;
      try {
        const status = await kernel.workflow.retrieve(original.commandId).getStatus();
        if (status && !["ERROR", "MAX_RECOVERY_ATTEMPTS_EXCEEDED"].includes(status.status)) {
          continue;
        }
        await kernel.getServices().broker.startWorkflow("iam.recoverLifecycle", original, {
          source: "content",
          operation: "recoverLifecycle",
          resourceId: original.commandId,
          content: original,
          onFailed: "restart",
        });
      } catch (error) {
        failures.push(error);
      }
    }
    if (page.length < 100) {
      break;
    }
  }
  if (failures.length) {
    throw new AggregateError(failures, "Lifecycle dispatch failed");
  }
}
