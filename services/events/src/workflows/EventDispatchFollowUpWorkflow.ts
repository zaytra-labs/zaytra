import { type EventScope } from "@zaytra/event-contracts";
import { Injectable } from "@nestjs/common";
import {
  BrokerWorkflows,
  DBOS,
  InjectBroker,
  ServiceBroker,
  Workflow,
  WorkflowStep,
} from "@zaytra/service-runtime";
import { Kernel } from "../kernel/Kernel.js";
import { HasClaimableEventsScript } from "../scripts/DispatchScripts.js";
import { startDispatchCoordinator } from "./EventDispatchCoordinator.js";
import {
  DISPATCH_FOLLOW_UP_WAIT_SECONDS,
  nextDispatchCoordinatorId,
  RUNNING_WORKFLOW_STATUSES,
} from "./EventDispatchPolicy.js";
import { retryMechanismStep } from "./EventMechanismRetry.js";
import { TransactionalStep } from "./EventsTransactionalStep.js";

export interface DispatchFollowUpInput {
  readonly scope: EventScope;
  /** The coordinator that started this follow-up as its last step. */
  readonly coordinatorId: string;
}

export interface DispatchFollowUpResult {
  /** The coordinator that takes the remaining events, or null when there is nothing to claim. */
  nextCoordinatorId: string | null;
}

/**
 * Closes the gap between the last selection of a coordinator and the end of its run. Until the run
 * ends it holds the deduplication ID of the scope, so an event stored in the gap joins a
 * coordinator that selects nothing more. A start joins only a coordinator that has not ended, and
 * its event is committed before the start. So a check after the end sees every such event.
 */
@Injectable()
export class EventDispatchFollowUpWorkflow extends BrokerWorkflows<
  DispatchFollowUpInput,
  DispatchFollowUpResult
> {
  constructor(@InjectBroker("events") broker: ServiceBroker) {
    super(broker);
  }

  get transactionKernel(): Kernel {
    return Kernel.getInstance();
  }

  @Workflow("dispatchFollowUp")
  async run(input: DispatchFollowUpInput): Promise<DispatchFollowUpResult> {
    await retryMechanismStep("events.dispatchFollowUp", "awaitCoordinator", () =>
      awaitCoordinatorEnd(input.coordinatorId),
    );
    const claimable = await retryMechanismStep("events.dispatchFollowUp", "check", () =>
      this.hasClaimableEvents(input.scope),
    );
    if (!claimable) {
      return { nextCoordinatorId: null };
    }
    // This start may join a newer coordinator that is ending too; the follow-up of that one
    // makes the same check.
    const nextCoordinatorId = await retryMechanismStep(
      "events.dispatchFollowUp",
      "enqueueCoordinator",
      () => this.enqueueCoordinator(input),
    );
    return { nextCoordinatorId };
  }

  @TransactionalStep()
  private hasClaimableEvents(scope: EventScope): Promise<boolean> {
    return this.transactionKernel.executeScript(HasClaimableEventsScript, { scope });
  }

  @WorkflowStep({ retry: { maxAttempts: 1, intervalSeconds: 0, backoffRate: 1 } })
  private async enqueueCoordinator({
    scope,
    coordinatorId,
  }: DispatchFollowUpInput): Promise<string> {
    const { workflowId } = await startDispatchCoordinator(this.broker, {
      scope,
      workflowId: nextDispatchCoordinatorId(scope, coordinatorId),
      idempotency: {
        source: "workflow",
        workflowId: DBOS.workflowID!,
        stepId: "dispatch",
        organizationId: scope.scopeType === "organization" ? scope.scopeId : undefined,
      },
    });
    return workflowId;
  }
}

/**
 * Returns once DBOS no longer shows the coordinator running: a terminal status, or no record when
 * its history is already deleted. Each wait is bounded, so a record deleted right after the end
 * delays the check by one wait at most.
 */
export async function awaitCoordinatorEnd(coordinatorId: string): Promise<void> {
  for (;;) {
    const status = (await DBOS.getWorkflowStatus(coordinatorId))?.status;
    if (status === undefined || !RUNNING_WORKFLOW_STATUSES.has(status)) {
      return;
    }
    try {
      await DBOS.getResult(coordinatorId, DISPATCH_FOLLOW_UP_WAIT_SECONDS);
    } catch {
      // The coordinator failed or was cancelled; the next status read confirms that it ended.
    }
  }
}
