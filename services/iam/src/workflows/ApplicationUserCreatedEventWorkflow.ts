import { Injectable } from "@nestjs/common";
import type {
  ApplicationUserCreatedEvent,
  ApplicationUserDeletedEvent,
  ApplicationUserStatusChangedEvent,
  ApplicationUserUpdatedEvent,
  EventPayloadOf,
} from "@zaytra/event-contracts";
import {
  eventWorkflowContext,
  type WorkflowExecutionContext,
  BrokerWorkflows,
  DBOS,
  InjectBroker,
  ServiceBroker,
  Workflow,
  emitEvent,
} from "@zaytra/service-runtime";

export interface ApplicationUserCreatedEventWorkflowInput {
  readonly applicationId: string;
  readonly organizationId: string;
  readonly applicationUserId: string;
}

export interface ApplicationUserUpdatedEventWorkflowInput extends ApplicationUserCreatedEventWorkflowInput {
  readonly changedFields: ApplicationUserUpdatedEvent["payload"]["changedFields"];
  readonly updatedAt: string;
}

export interface ApplicationUserStatusChangedEventWorkflowInput extends ApplicationUserCreatedEventWorkflowInput {
  readonly previousStatus: "active" | "blocked";
  readonly status: "active" | "blocked";
  readonly changedAt: string;
}

export interface ApplicationUserDeletedEventWorkflowInput extends ApplicationUserCreatedEventWorkflowInput {
  readonly deletedAt: string;
}

type ApplicationUserEventType =
  | "applicationUserCreated"
  | "applicationUserUpdated"
  | "applicationUserStatusChanged"
  | "applicationUserDeleted";

/** One member per type, so the payload always matches the contract of its `eventType`. */
type ApplicationUserEvent = {
  [K in ApplicationUserEventType]: { eventType: K; payload: EventPayloadOf<K> };
}[ApplicationUserEventType];

abstract class ApplicationUserEventWorkflow extends BrokerWorkflows {
  protected constructor(broker: ServiceBroker) {
    super(broker);
  }

  protected emit(
    input: ApplicationUserEvent & { source: ApplicationUserCreatedEventWorkflowInput },
    workflowContext?: WorkflowExecutionContext,
  ): Promise<unknown> {
    const { source: _source, ...event } = input;
    return emitEvent(
      this.broker,
      {
        ...event,
        context: { organizationId: input.source.organizationId },
        subject: {
          type: "applicationUser",
          id: input.source.applicationUserId,
        },
        emitKey: `application-user:${input.source.applicationId}:${input.source.applicationUserId}:${input.eventType}`,
      },
      {
        source: "workflow",
        workflowId: DBOS.workflowID!,
        stepId: `emit:${input.eventType}`,
        callId: input.source.applicationUserId,
      },
      { workflowContext: eventWorkflowContext(input.source.organizationId, workflowContext) },
    );
  }
}

@Injectable()
export class ApplicationUserCreatedEventWorkflow extends ApplicationUserEventWorkflow {
  constructor(@InjectBroker("iam") broker: ServiceBroker) {
    super(broker);
  }

  @Workflow("applicationUserCreatedEvent")
  async run(
    input: ApplicationUserCreatedEventWorkflowInput,
    workflowContext?: WorkflowExecutionContext,
  ): Promise<void> {
    const payload: ApplicationUserCreatedEvent["payload"] = {
      applicationId: input.applicationId,
      applicationUserId: input.applicationUserId,
    };

    await this.emit(
      { eventType: "applicationUserCreated", payload, source: input },
      workflowContext,
    );
  }
}

@Injectable()
export class ApplicationUserUpdatedEventWorkflow extends ApplicationUserEventWorkflow {
  constructor(@InjectBroker("iam") broker: ServiceBroker) {
    super(broker);
  }

  @Workflow("applicationUserUpdatedEvent")
  async run(
    input: ApplicationUserUpdatedEventWorkflowInput,
    workflowContext?: WorkflowExecutionContext,
  ): Promise<void> {
    const payload: ApplicationUserUpdatedEvent["payload"] = {
      applicationId: input.applicationId,
      applicationUserId: input.applicationUserId,
      changedFields: input.changedFields,
      updatedAt: input.updatedAt,
    };
    await this.emit(
      { eventType: "applicationUserUpdated", payload, source: input },
      workflowContext,
    );
  }
}

@Injectable()
export class ApplicationUserStatusChangedEventWorkflow extends ApplicationUserEventWorkflow {
  constructor(@InjectBroker("iam") broker: ServiceBroker) {
    super(broker);
  }

  @Workflow("applicationUserStatusChangedEvent")
  async run(
    input: ApplicationUserStatusChangedEventWorkflowInput,
    workflowContext?: WorkflowExecutionContext,
  ): Promise<void> {
    const payload: ApplicationUserStatusChangedEvent["payload"] = {
      applicationId: input.applicationId,
      applicationUserId: input.applicationUserId,
      previousStatus: input.previousStatus,
      status: input.status,
      changedAt: input.changedAt,
    };
    await this.emit(
      {
        eventType: "applicationUserStatusChanged",
        payload,
        source: input,
      },
      workflowContext,
    );
  }
}

@Injectable()
export class ApplicationUserDeletedEventWorkflow extends ApplicationUserEventWorkflow {
  constructor(@InjectBroker("iam") broker: ServiceBroker) {
    super(broker);
  }

  @Workflow("applicationUserDeletedEvent")
  async run(
    input: ApplicationUserDeletedEventWorkflowInput,
    workflowContext?: WorkflowExecutionContext,
  ): Promise<void> {
    const payload: ApplicationUserDeletedEvent["payload"] = {
      applicationId: input.applicationId,
      applicationUserId: input.applicationUserId,
      deletedAt: input.deletedAt,
    };
    await this.emit(
      { eventType: "applicationUserDeleted", payload, source: input },
      workflowContext,
    );
  }
}
