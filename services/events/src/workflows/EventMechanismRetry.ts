import { Logger } from "@nestjs/common";
import { DBOS, toOperationError } from "@zaytra/service-runtime";
import {
  recordMechanismStepRetry,
  type MechanismWorkflow,
} from "../observability/EventDispatchMetrics.js";
import {
  MECHANISM_RETRY_MAX_DELAY_MS,
  MECHANISM_RETRY_MIN_DELAY_MS,
} from "./EventDispatchPolicy.js";

const logger = new Logger("EventMechanismRetry");

/**
 * Repeats one step of the dispatch mechanism until it succeeds. A failure here is an
 * infrastructure fault or an Events defect, not a handler rejection, so nothing goes to DLQ
 * and the workflow never records ERROR: DBOS cannot resume an ERROR workflow in place.
 *
 * A loop in workflow code rather than step retry options: transactional steps have no retry
 * policy, and DBOS step retries have no upper bound on the pause. Every failed attempt and
 * every pause is checkpointed, so a replay takes the same path.
 */
export async function retryMechanismStep<T>(
  workflow: MechanismWorkflow,
  step: string,
  run: () => Promise<T>,
): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await run();
    } catch (error) {
      const failure = toOperationError(error);
      const errorCode = failure.code ?? "UNKNOWN";
      recordMechanismStepRetry(workflow, step, errorCode);
      logger.warn(
        { workflow, workflowId: DBOS.workflowID, step, attempt, errorCode, error },
        "Event dispatch step failed; retrying",
      );
      await DBOS.sleep(
        Math.min(
          MECHANISM_RETRY_MAX_DELAY_MS,
          MECHANISM_RETRY_MIN_DELAY_MS * 2 ** Math.min(attempt, 11),
        ),
      );
    }
  }
}
