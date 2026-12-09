import { Error as DBOSSDKError } from "@dbos-inc/dbos-sdk";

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
  workflowId: string,
  wait: () => Promise<TResult>,
): Promise<TResult> {
  try {
    return await wait();
  } catch (error) {
    if (error instanceof DBOSSDKError.DBOSNonExistentWorkflowError) {
      throw new WorkflowResultUnavailableError(workflowId, { cause: error });
    }
    throw error;
  }
}
