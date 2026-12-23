import { Injectable } from "@nestjs/common";
import type {
  ApplicationUserCreatedEvent,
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
  KernelError,
  ServiceBroker,
  Workflow,
  emitEvent,
} from "@zaytra/service-runtime";
import { sql } from "drizzle-orm";
import { Kernel } from "../kernel/Kernel.js";
import { applicationRealmId } from "../repositories/models/auth.js";
import {
  parseApplicationUserFact,
  type ApplicationUserFact,
  type ApplicationUserFactName,
  type ApplicationUserProjectionChangedInput,
  type ApplicationUserProvisioningRequiredInput,
  type ApplicationUserStatusChangedInput,
} from "../services/ApplicationUserLifecyclePort.js";
import { TransactionalStep } from "./IamTransactionalStep.js";

export type {
  ApplicationUserProvisioningRequiredInput as ApplicationUserCreatedEventWorkflowInput,
  ApplicationUserProjectionChangedInput as ApplicationUserUpdatedEventWorkflowInput,
  ApplicationUserStatusChangedInput as ApplicationUserStatusChangedEventWorkflowInput,
} from "../services/ApplicationUserLifecyclePort.js";

type ApplicationUserEventType =
  "applicationUserCreated" | "applicationUserUpdated" | "applicationUserStatusChanged";

/** One member per type, so the payload always matches the contract of its `eventType`. */
type ApplicationUserEvent = {
  [K in ApplicationUserEventType]: { eventType: K; payload: EventPayloadOf<K> };
}[ApplicationUserEventType];

abstract class ApplicationUserEventWorkflow extends BrokerWorkflows {
  protected constructor(broker: ServiceBroker) {
    super(broker);
  }

  get transactionKernel(): Kernel {
    return Kernel.getInstance();
  }

  /** Accept only a valid fact whose identifiers belong to one application realm. */
  protected async verified<K extends ApplicationUserFactName>(
    name: K,
    input: unknown,
  ): Promise<ApplicationUserFact<K>> {
    const fact = parseApplicationUserFact(name, input);
    if (!(await this.sharesRealm(fact))) {
      throw new KernelError("Application user fact combines different realms", "INVALID_SCOPE");
    }
    return fact;
  }

  // The user or the whole application may already be deleted. Only a stored record of another
  // organization or realm contradicts the fact.
  @TransactionalStep()
  private async sharesRealm(fact: ApplicationUserProvisioningRequiredInput): Promise<boolean> {
    const { applicationId, organizationId, applicationUserId } = fact;
    const { rows } = await this.transactionKernel.repository.txManager
      .getConnection()
      .execute<{ consistent: boolean }>(
        sql`SELECT NOT EXISTS (SELECT FROM iam.application
            WHERE id = ${applicationId} AND organization_id <> ${organizationId})
          AND NOT EXISTS (SELECT FROM iam.auth_user WHERE id = ${applicationUserId}
            AND realm_id IS DISTINCT FROM ${applicationRealmId(applicationId)}) AS consistent`,
      );
    return rows[0]?.consistent === true;
  }

  protected emit(
    input: ApplicationUserEvent & { source: ApplicationUserProvisioningRequiredInput },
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
    params: ApplicationUserProvisioningRequiredInput,
    workflowContext?: WorkflowExecutionContext,
  ): Promise<void> {
    const input = await this.verified("applicationUserCreatedEvent", params);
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
    params: ApplicationUserProjectionChangedInput,
    workflowContext?: WorkflowExecutionContext,
  ): Promise<void> {
    const input = await this.verified("applicationUserUpdatedEvent", params);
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
    params: ApplicationUserStatusChangedInput,
    workflowContext?: WorkflowExecutionContext,
  ): Promise<void> {
    const input = await this.verified("applicationUserStatusChangedEvent", params);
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
