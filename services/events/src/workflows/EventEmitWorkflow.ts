import { Injectable } from "@nestjs/common";
import {
  eventWorkflowContext,
  BrokerWorkflows,
  Workflow,
  InjectBroker,
  ServiceBroker,
  DBOS,
  type WorkflowExecutionContext,
} from "@zaytra/service-runtime";
import type { DomainEvent, EventEmitParams, EventEmitResult } from "@zaytra/event-contracts";
import {
  makeDeterministicCorrelationId,
  makeEmitIdentity,
  makeEventId,
} from "@zaytra/event-contracts";
import { TransactionalStep } from "./EventsTransactionalStep.js";
import { PersistEventScript } from "../scripts/PersistEventScript.js";
import { Kernel } from "../kernel/Kernel.js";
import { startDispatchCoordinator } from "./EventDispatchCoordinator.js";
import { DISPATCH_ACCUMULATION_DELAY_SECONDS } from "./EventDispatchPolicy.js";

export type EmitParams<TType extends string = string, TPayload = unknown> = EventEmitParams<
  TType,
  TPayload
>;

type TrustedEmitParams<TType extends string = string, TPayload = unknown> = EmitParams<
  TType,
  TPayload
> & { readonly source: string };

@Injectable()
export class EventEmitWorkflow extends BrokerWorkflows {
  constructor(@InjectBroker("events") broker: ServiceBroker) {
    super(broker);
  }

  private get kernel(): Kernel {
    return Kernel.getInstance();
  }

  get transactionKernel(): Kernel {
    return this.kernel;
  }

  /**
   * Only persists the event and enqueues the organization coordinator after an accumulation
   * window. Publication never waits for handlers and does not imply delivery.
   */
  @Workflow("emit")
  async run(
    params: TrustedEmitParams,
    workflowContext?: WorkflowExecutionContext,
  ): Promise<EventEmitResult> {
    const { event: pendingEvent, emitIdentity } = this.buildEvent(params);
    const organizationId = pendingEvent.context.organizationId;
    // Rejects an organization that differs from the parent's identity.
    eventWorkflowContext(organizationId, workflowContext);
    const persisted = await this.stepPersistEvent(pendingEvent);

    await startDispatchCoordinator(this.broker, {
      organizationId,
      workflowId: `events:dispatch:${organizationId}:emit:${persisted.eventId}`,
      idempotency: {
        source: "workflow",
        workflowId: DBOS.workflowID!,
        stepId: "enqueueDispatch",
        callId: emitIdentity,
        organizationId,
      },
      delaySeconds: DISPATCH_ACCUMULATION_DELAY_SECONDS,
    });

    return {
      eventId: persisted.eventId,
      eventType: pendingEvent.eventType,
      eventSequence: persisted.eventSequence,
      publishedAt: persisted.timestamp,
      status: "pending",
    };
  }

  @TransactionalStep()
  private async stepPersistEvent(
    event: DomainEvent,
  ): Promise<{ eventId: string; timestamp: string; eventSequence: number }> {
    return this.kernel.executeScript(
      PersistEventScript,
      { event },
      {
        requestId: event.context.correlationId,
      },
    );
  }

  private buildEvent(params: TrustedEmitParams): {
    event: DomainEvent;
    emitIdentity: string;
  } {
    if (!params.emitKey || params.emitKey.trim().length === 0) {
      throw new Error("emitKey is required and must be non-empty");
    }

    const parentWorkflowId = DBOS.workflowID;
    if (!parentWorkflowId) {
      throw new Error("events.emit must be called from workflow code");
    }

    const emitIdentity = makeEmitIdentity({
      parentWorkflowId,
      eventType: params.eventType,
      emitKey: params.emitKey,
    });

    const eventId = makeEventId({
      organizationId: params.context.organizationId,
      emitIdentity,
    });

    const correlationId =
      params.context.correlationId ?? makeDeterministicCorrelationId(parentWorkflowId);

    const event: DomainEvent = {
      eventId,
      eventType: params.eventType,
      timestamp: "",
      source: params.source,
      payload: params.payload,
      emitKey: params.emitKey,
      parentWorkflowId,
      context: {
        ...params.context,
        correlationId,
      },
      subject: params.subject,
      actor: params.actor ?? { type: "service", id: params.source },
    };

    return { event, emitIdentity };
  }
}
