import type { DBOSClient } from "@dbos-inc/dbos-sdk";

/**
 * The workflow was accepted, but its result can no longer be read: DBOS history of a finished
 * workflow is removed by retention. Callers that need the outcome after completion must read it
 * from the owning domain table instead of waiting on the workflow.
 */
export class WorkflowResultUnavailableError extends Error {
  readonly code = "WORKFLOW_RESULT_UNAVAILABLE";
  readonly retryable = false;

  constructor(
    readonly workflowId: string,
    options?: { cause?: unknown },
  ) {
    super(`Result of workflow ${workflowId} is unavailable`, options);
    this.name = "WorkflowResultUnavailableError";
  }
}

/** Waits for an accepted workflow; a missing history row ends the wait instead of polling forever. */
export async function awaitAcceptedWorkflowResult<TResult>(
  client: DBOSClient,
  workflowId: string,
): Promise<TResult> {
  let firstWait = true;
  for (;;) {
    const status = await client.retrieveWorkflow(workflowId).getStatus();
    if (!status) {
      throw new WorkflowResultUnavailableError(workflowId);
    }
    // Read success and output atomically. Retention can delete the row before another query.
    if (status.status === "SUCCESS") {
      return status.output as TResult;
    }
    // Short, nested commands otherwise pay a full SDK polling interval at each boundary.
    // Limit faster polling to the first second of an active wait, then use the SDK default.
    const result = await client.getResult<TResult>(
      workflowId,
      firstWait ? { timeoutSeconds: 1, pollingIntervalMs: 200 } : 5,
    );
    if (result !== null) {
      return result;
    }
    // A null can mean either timeout or successful completion. Recheck the row in both cases.
    firstWait = false;
  }
}
