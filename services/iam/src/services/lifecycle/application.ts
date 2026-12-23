import { sql } from "drizzle-orm";
import type { WorkflowExecutionContext } from "@zaytra/service-runtime";
import type { Kernel } from "../../kernel/Kernel.js";
import type { LifecycleInput } from "./contracts.js";
import { priorOutcome } from "./commands.js";
import { transition, type Decision } from "./transitions.js";

// Enclose the mutation, typed result, publication facts and replay index in a single IAM step.
export function applyLifecycle(
  kernel: Kernel,
  input: LifecycleInput,
  ctx: WorkflowExecutionContext,
) {
  const db = kernel.repository.txManager.getConnection();
  return kernel.repository.commandResults.once<Decision>(ctx, "lifecycle", async () => {
    const prior = await priorOutcome(db, input);
    if (prior) {
      return { result: prior };
    }
    const decision = await transition(kernel, input);
    if (!decision.result.error) {
      const { scopedKey, digest, change } = input;
      await db.execute(sql`
          INSERT INTO iam.lifecycle_command(scoped_key,account_lookup,input_digest,command_id,
            organization_id,project_id,outcome,settled)
          VALUES (${scopedKey},${input.accountLookup ?? null},${digest},${ctx.commandId},${change.organizationId},
            ${change.projectId ?? null},${JSON.stringify(decision.result)}::jsonb,${!decision.fact})`);
    }
    return decision;
  });
}

export async function settleLifecycle(kernel: Kernel, commandId: string) {
  const db = kernel.repository.txManager.getConnection();
  await db.execute(
    sql`UPDATE iam.lifecycle_command SET settled=true WHERE command_id=${commandId}`,
  );
}
