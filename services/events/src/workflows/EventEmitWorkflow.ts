import { scopeContext, eventScope } from "@zaytra/event-contracts";
import { auditPublications } from "./AuditPublication.js";
import { AUDIT_FACT } from "@zaytra/event-contracts/platform";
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
import { collectContributions, getConfig } from "@zaytra/service-config";
import {
  auditContract,
  makeDeterministicCorrelationId,
  publicationIdentity,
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
> & { readonly source: string; readonly commandId?: string };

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
   * Only persists the event and enqueues the scope coordinator after an accumulation
   * window. Publication never waits for handlers and does not imply delivery.
   */
  @Workflow("emit")
  async run(
    params: TrustedEmitParams,
    workflowContext?: WorkflowExecutionContext,
  ): Promise<EventEmitResult> {
    // The signed command ID is stable across restart generations. DBOS.workflowID
    // names one attempt and can change after persistence but before acknowledgement.
    const publicationId = workflowContext?.commandId;
    if (!DBOS.workflowID || !publicationId) {
      throw new Error("Missing event publication identity");
    }
    const { event: pendingEvent, emitIdentity } = this.buildEvent(params, publicationId);
    const scope = eventScope(pendingEvent.context);
    const instanceEvent =
      auditContract(pendingEvent.eventType)?.scope === "INSTANCE" ||
      collectContributions("instanceEvents").some(
        ({ service, value }) =>
          service === pendingEvent.source && value.includes(pendingEvent.eventType),
      );
    if (
      (scope.scopeType === "instance") !== instanceEvent ||
      (scope.scopeType === "instance" && scope.scopeId !== getConfig().workflows?.instance_id)
    ) {
      throw new Error("Unregistered instance producer or invalid event scope");
    }
    // Rejects an organization that differs from the parent's identity.
    eventWorkflowContext(scope, workflowContext);
    // A workflow publishes under its command. Any other caller has no command of its own, so the
    // fact is recorded under this publication, whose ID is equal for every retry of the request.
    const commandId = params.commandId ?? publicationId;
    const facts = auditPublications(pendingEvent, params.audit, commandId);
    const privateOnly = auditContract(pendingEvent.eventType)?.privateOnly;
    const primary = privateOnly ? facts[0]! : pendingEvent;
    const persisted = await this.stepPersistEvent(primary, privateOnly ? facts.slice(1) : facts);

    await startDispatchCoordinator(this.broker, {
      scope,
      workflowId: `events:dispatch:${scope.scopeType}:${scope.scopeId}:emit:${persisted.eventId}`,
      idempotency: {
        source: "workflow",
        workflowId: DBOS.workflowID!,
        stepId: "enqueueDispatch",
        callId: emitIdentity,
        organizationId: scope.scopeType === "organization" ? scope.scopeId : undefined,
      },
      delaySeconds: DISPATCH_ACCUMULATION_DELAY_SECONDS,
    });

    return {
      eventId: persisted.eventId,
      eventType: primary.eventType,
      eventSequence: persisted.eventSequence,
      publishedAt: persisted.timestamp,
      status: "pending",
    };
  }

  @TransactionalStep()
  private async stepPersistEvent(
    event: DomainEvent,
    facts: DomainEvent[],
  ): Promise<{ eventId: string; timestamp: string; eventSequence: number }> {
    if (
      (facts.length || event.eventType === AUDIT_FACT) &&
      !this.broker.hasAction(
        (getConfig().services?.audit?.broker_name ?? "audit") + "." + AUDIT_FACT + ":batch",
      )
    ) {
      throw new Error("Missing required Audit subscription");
    }
    return this.kernel.executeScript(
      PersistEventScript,
      { event, facts },
      {
        requestId: event.context.correlationId,
      },
    );
  }

  private buildEvent(
    params: TrustedEmitParams,
    parentWorkflowId: string,
  ): {
    event: DomainEvent;
    emitIdentity: string;
  } {
    if (!params.emitKey || params.emitKey.trim().length === 0) {
      throw new Error("emitKey is required and must be non-empty");
    }

    const { emitIdentity, eventId } = publicationIdentity({
      parentWorkflowId,
      eventType: params.eventType,
      emitKey: params.emitKey,
      ...scopeContext(eventScope(params.context)),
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
