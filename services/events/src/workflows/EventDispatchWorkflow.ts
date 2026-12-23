import { type EventScope } from "@zaytra/event-contracts";
import { Injectable } from "@nestjs/common";
import {
  BrokerWorkflows,
  DBOS,
  eventWorkflowContext,
  InjectBroker,
  KernelError,
  ServiceBroker,
  Workflow,
} from "@zaytra/service-runtime";
import type { EventDispatchInput, EventDispatchResult } from "@zaytra/event-contracts";
import { Kernel } from "../kernel/Kernel.js";
import { recordCoordinatorPageFailure } from "../observability/EventDispatchMetrics.js";
import { PageHoldsClaimedEventsScript } from "../scripts/DispatchScripts.js";
import { TransactionalStep } from "./EventsTransactionalStep.js";
import {
  DISPATCH_MAX_PAGES,
  DISPATCH_PAGE_WAIT_SECONDS,
  dispatchFollowUpWorkflowId,
  dispatchPageWorkflowId,
} from "./EventDispatchPolicy.js";
import type { DispatchFollowUpInput } from "./EventDispatchFollowUpWorkflow.js";
import type { DispatchPageInput, DispatchPageResult } from "./EventDispatchPageWorkflow.js";

type OwnerResolution = { kind: "continue" } | { kind: "stop"; stop: EventDispatchResult["stop"] };

/**
 * The only dispatch coordinator of a scope (deduplicated on `event_dispatch`). It never
 * sleeps in the queue: a full window, a working owner page or a slow page end the run, and
 * `settlePage` or the scheduler enqueue the next coordinator. Events stored after its last
 * selection belong to its follow-up; a run that ends with an error leaves them to the scheduler.
 */
@Injectable()
export class EventDispatchWorkflow extends BrokerWorkflows<
  EventDispatchInput,
  EventDispatchResult
> {
  constructor(@InjectBroker("events") broker: ServiceBroker) {
    super(broker);
  }

  get transactionKernel(): Kernel {
    return Kernel.getInstance();
  }

  @Workflow("dispatch")
  async run(input: EventDispatchInput): Promise<EventDispatchResult> {
    const result = await this.claimPages(input);
    // The last step: until this run ends, every start of the scope still joins it.
    await this.startFollowUp(input.scope);
    return result;
  }

  private async startFollowUp(scope: EventScope): Promise<void> {
    const coordinatorId = DBOS.workflowID!;
    await this.broker.startWorkflow<DispatchFollowUpInput>(
      "events.dispatchFollowUp",
      { scope, coordinatorId },
      {
        source: "workflow",
        workflowId: coordinatorId,
        stepId: "dispatchFollowUp",
        organizationId: scope.scopeType === "organization" ? scope.scopeId : undefined,
      },
      {
        workflowId: dispatchFollowUpWorkflowId(coordinatorId),
        workflowContext: eventWorkflowContext(scope),
      },
    );
  }

  private async claimPages(input: EventDispatchInput): Promise<EventDispatchResult> {
    const coordinatorId = DBOS.workflowID!;
    let claimed = 0;
    for (let page = 1; page <= DISPATCH_MAX_PAGES; page++) {
      const pageId = dispatchPageWorkflowId(coordinatorId, page);
      await this.broker.startWorkflow<DispatchPageInput>(
        "events.dispatchPage",
        { scope: input.scope },
        {
          source: "workflow",
          workflowId: coordinatorId,
          stepId: "dispatchPage",
          callId: String(page),
          organizationId:
            input.scope.scopeType === "organization" ? input.scope.scopeId : undefined,
        },
        { workflowId: pageId, workflowContext: eventWorkflowContext(input.scope) },
      );
      let result: DispatchPageResult | null;
      try {
        // The wait is a checkpoint; a page returns once its deliveries are enqueued. The page is a
        // direct child of this run, so its history is kept while the coordinator waits.
        result = await DBOS.getResult<DispatchPageResult>(pageId, DISPATCH_PAGE_WAIT_SECONDS);
      } catch (error) {
        // Cancelled, dead-lettered or broken by the engine: the page is an owner to resolve.
        this.logger.warn(
          { error, pageId, scope: input.scope },
          "Event dispatch page result unavailable, resolving owner",
        );
        result = { kind: "blocked", ownerPageId: pageId };
      }
      // A slow page keeps working without its parent; do not hold an event_dispatch slot. The next
      // coordinator learns what the page did from the journal, not from this run.
      if (result === null) {
        return { pages: page, claimed, stop: "pageTimeout" };
      }
      switch (result.kind) {
        case "claimed":
          claimed += result.claimed;
          continue;
        case "empty":
          return { pages: page, claimed, stop: "empty" };
        case "windowFull":
          return { pages: page, claimed, stop: "windowFull" };
        case "blocked": {
          const resolution = await this.resolveOwner(input.scope, result.ownerPageId);
          if (resolution.kind === "stop") {
            return { pages: page, claimed, stop: resolution.stop };
          }
          continue;
        }
      }
    }
    return { pages: DISPATCH_MAX_PAGES, claimed, stop: "pageLimit" };
  }

  /**
   * An owner page holds `claimed` rows. DBOS answers only whether the owner runs now; a missing
   * record means it does not. Whether it finished comes from the journal: a page leaves `claimed`
   * before it returns, so an owner without `claimed` rows is done even when its history is gone.
   * Resume keeps the checkpointed page, subscription snapshot and delivery IDs, so manifest
   * changes after the original accept do not alter the page.
   */
  private async resolveOwner(scope: EventScope, ownerPageId: string): Promise<OwnerResolution> {
    const status = (await DBOS.getWorkflowStatus(ownerPageId))?.status;
    switch (status) {
      case "PENDING":
      case "ENQUEUED":
      case "DELAYED":
        // The owner works and finishes the page itself; waiting would hold a dispatch slot.
        return { kind: "stop", stop: "blocked" };
      case "CANCELLED":
        // Cancellation is an operator decision; an automatic resume would undo it.
        return { kind: "stop", stop: "blocked" };
      case "MAX_RECOVERY_ATTEMPTS_EXCEEDED": {
        this.logger.warn({ ownerPageId }, "Resuming dead-lettered event dispatch page");
        await DBOS.resumeWorkflow(ownerPageId);
        try {
          const result = await DBOS.getResult<DispatchPageResult>(
            ownerPageId,
            DISPATCH_PAGE_WAIT_SECONDS,
          );
          if (result !== null) {
            return { kind: "continue" };
          }
        } catch (error) {
          // The next attempt belongs to a coordinator started by the scheduler.
          this.logger.warn({ error, ownerPageId }, "Resumed event dispatch page failed");
          throw this.pageFailed(ownerPageId, "Event dispatch page failed again after resume");
        }
        // No result within the wait: the page is slow, or it finished and its record is gone.
        return (await this.ownerHoldsClaimedEvents(scope, ownerPageId))
          ? { kind: "stop", stop: "pageTimeout" }
          : { kind: "continue" };
      }
      case "ERROR":
        // ERROR is not produced by step failures, so it is an engine or code defect; DBOS cannot
        // resume it in place.
        throw this.pageFailed(ownerPageId, "Event dispatch page is ERROR");
      default:
        // SUCCESS or no record: the owner does not run. It finished between the accept attempt
        // and this read unless it still holds `claimed` rows; then it ended without finishing the
        // page and its history is gone, so nothing can resume it.
        if (!(await this.ownerHoldsClaimedEvents(scope, ownerPageId))) {
          return { kind: "continue" };
        }
        throw this.pageFailed(
          ownerPageId,
          `Event dispatch page is ${status ?? "gone"} but still holds claimed events`,
        );
    }
  }

  /** A failed read ends this run; the scheduler enqueues the next coordinator. */
  @TransactionalStep()
  private ownerHoldsClaimedEvents(scope: EventScope, ownerPageId: string): Promise<boolean> {
    return this.transactionKernel.executeScript(PageHoldsClaimedEventsScript, {
      scope,
      pageId: ownerPageId,
    });
  }

  private pageFailed(ownerPageId: string, message: string): KernelError {
    recordCoordinatorPageFailure();
    this.logger.error({ ownerPageId }, message);
    return new KernelError(message, "EVENT_DISPATCH_PAGE_FAILED", { ownerPageId });
  }
}
