import {
  DBOS,
  buildIdempotencyKey,
  isTransientOperationFailure,
  toOperationError,
  retryCheckpointedOperation,
  type ClientIdempotencyContext,
  type WorkflowExecutionContext,
} from "@zaytra/workflow-runtime";
import { BrokerTransportError } from "./BrokerRuntimeTypes.js";
import type { ServiceBroker } from "./ServiceBroker.js";

const terminal = new Set(["SUCCESS", "ERROR", "CANCELLED", "MAX_RECOVERY_ATTEMPTS_EXCEEDED"]);

function rejected(error: unknown) {
  if (error && typeof error === "object" && "outcome" in error && error.outcome === "unknown") {
    return false;
  }
  return !isTransientOperationFailure(error);
}

/** Called only from the owner's authenticated background dispatcher, never from a mutation worker. */
export async function dispatchIntegrationMutation<Result>(
  broker: Pick<
    ServiceBroker,
    | "serviceName"
    | "getWorkflowRegistry"
    | "getWorkflowStatus"
    | "startWorkflow"
    | "getWorkflowResult"
  >,
  context: WorkflowExecutionContext | undefined,
  operation: string,
  input: unknown,
  identity: ClientIdempotencyContext,
  partition: string,
): Promise<Result> {
  const owner = broker.serviceName;
  if (
    !context?.commandId ||
    !context.requestHash ||
    context.scope.kind !== "instance" ||
    context.callerService !== owner ||
    context.authorization ||
    !operation.startsWith(owner + ".") ||
    context.commandId !== DBOS.workflowID
  ) {
    throw Error("FORBIDDEN");
  }
  const admission = broker.getWorkflowRegistry().integrationAdmission;
  // Preserve the pre-dispatcher mutation identity across restarts and deployments.
  const workflowId = buildIdempotencyKey(operation, {
    ...identity,
    callerService: owner,
    instanceId: context.scope.instanceId,
  });
  const permit = { dispatcher: context.commandId, workflowId, requestHash: context.requestHash };
  const finish = () => retryCheckpointedOperation(() => admission.finish(permit));
  const status = () =>
    retryCheckpointedOperation(
      async () => (await broker.getWorkflowStatus(operation, workflowId))?.status ?? null,
    );

  for (let attempt = 0; ; attempt++) {
    const state = await retryCheckpointedOperation(() => admission.claim(permit));
    if (state === "finished") {
      break;
    }
    if (state === "claimed") {
      try {
        // startWorkflow checkpoints the acknowledgement, including remote submission.
        await broker.startWorkflow(operation, input, identity, {
          queueName: "aggregate_mutations",
          attributes: { zaytraIntegrationDispatcher: permit.dispatcher },
          enqueueOptions: { queuePartitionKey: partition },
        });
        break;
      } catch (error) {
        // The reply may have been lost after enqueue. Only the original child may proceed.
        if (rejected(error)) {
          // A delayed remote start must acquire this same row. Only a successful
          // conditional settlement proves no mutation was or can still be queued.
          if (await retryCheckpointedOperation(() => admission.rejectBeforeEnqueue(permit))) {
            throw error;
          }
          break;
        }
        if (await status()) {
          break;
        }
      }
    }
    await DBOS.sleep(Math.min(100 * 2 ** Math.min(attempt, 5), 3000));
  }
  let failed = false;
  for (let poll = 0; ; poll++) {
    const current = await status();
    // A missing *accepted* workflow has already completed and passed DBOS retention.
    if (!current || terminal.has(current)) {
      failed = !!current && current !== "SUCCESS";
      break;
    }
    await DBOS.sleep(Math.min(50 * 2 ** Math.min(poll, 5), 1000));
  }
  await finish();
  const outcome = await retryCheckpointedOperation(async () => {
    try {
      return await broker.getWorkflowResult<Result>(operation, workflowId);
    } catch (error) {
      // Re-reading a persisted exception cannot rerun the terminal child.
      if (!failed || error instanceof BrokerTransportError) {
        throw error;
      }
      return { failure: toOperationError(error) };
    }
  });
  if ("failure" in outcome) {
    throw outcome.failure;
  }
  if (outcome.pending) {
    throw Error("Unexpected active mutation after completion");
  }
  return outcome.result;
}
