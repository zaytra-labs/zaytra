import { fromEpochMilliseconds } from "@zaytra/drizzle-query/time";
import { Inject, Injectable } from "@nestjs/common";
import {
  BrokerWorkflows,
  ChildWorkflowStep,
  eventWorkflowContext,
  InjectBroker,
  KernelError,
  retryDurableOperation,
  ServiceBroker,
  SideEffectStep,
  Workflow,
  type WorkflowExecutionContext,
} from "@zaytra/service-runtime";
import { v5 as uuidv5 } from "uuid";
import { createApplicationAuthLiveStateInvalidationEvent } from "../../events/application-auth/index.js";
import { Kernel } from "../../kernel/Kernel.js";
import type { ApplicationAuthAdminCommand } from "../../services/ApplicationAuthAdminAuditPort.js";
import { emitIamEvent } from "../../services/emitIamEvent.js";
import { CommandEffects } from "../CommandEffects.js";
import { TransactionalStep } from "../IamTransactionalStep.js";

export interface ApplicationUserDeleteInput {
  readonly applicationId: string;
  readonly organizationId: string;
  readonly userId: string;
  /** Identifies the privacy request, so its repeat is the same command. */
  readonly requestId: string;
  /** The service that owns the application and asked for the deletion. */
  readonly requestedBy: string;
}

export interface ApplicationUserDeleteResult {
  readonly deleted: boolean;
}

/** The receipt of the deletion. A purge of the organization waits until its event is published. */
interface Removal {
  readonly organizationId: string;
  /** Null when the application had no such user. */
  readonly deletedAt: string | null;
}

type CommandContext = WorkflowExecutionContext & { readonly commandId: string };

/** Deletes a user of an application, records the deletion in Audit and publishes its event. */
@Injectable()
export class ApplicationUserDeleteWorkflow extends BrokerWorkflows<
  ApplicationUserDeleteInput,
  ApplicationUserDeleteResult
> {
  constructor(
    @InjectBroker("iam") broker: ServiceBroker,
    @Inject(Kernel) readonly transactionKernel: Kernel,
  ) {
    super(broker);
  }

  @Workflow("applicationUserDelete")
  async run(
    input: ApplicationUserDeleteInput,
    context?: WorkflowExecutionContext,
  ): Promise<ApplicationUserDeleteResult> {
    requireServiceCommand(input, context);
    const requestedAt = await retryDurableOperation(() => this.accept(context));
    const attempt = deletionAttempt(input, context.commandId, requestedAt);
    await this.report(attempt);
    const { deletedAt } = await retryDurableOperation(() => this.remove(input, context));
    await this.report(deletionResult(attempt, deletedAt !== null));
    if (deletedAt === null) {
      return { deleted: false };
    }
    const effects = new CommandEffects(this.transactionKernel, context);
    await effects.run("invalidate", () => this.invalidate(input, deletedAt));
    await effects.run("publish", () => this.publish(input, deletedAt, context));
    return { deleted: true };
  }

  /** The stored time gives every attempt of the command the same audit records. */
  @TransactionalStep()
  private accept(context: CommandContext): Promise<string> {
    return this.transactionKernel.repository.commandResults.once(
      context,
      "applicationUserDelete.requestedAt",
      async () => fromEpochMilliseconds(Date.now()),
    );
  }

  @TransactionalStep()
  private remove(input: ApplicationUserDeleteInput, context: CommandContext): Promise<Removal> {
    const { repository } = this.transactionKernel;
    return repository.commandResults.once(context, "applicationUserDelete", async () => {
      const { organizationId, applicationId, userId } = input;
      if (!(await repository.project.lockOrganization(organizationId))) {
        throw new KernelError("Organization unavailable", "TENANT_SUSPENDED");
      }
      const removed = await repository.applicationUser
        .forApplication(applicationId)
        .removeWithinTransaction(userId);
      return { organizationId, deletedAt: removed ? fromEpochMilliseconds(Date.now()) : null };
    });
  }

  @SideEffectStep({ retry: { maxAttempts: 3, intervalSeconds: 1, backoffRate: 2 } })
  private report(record: ApplicationAuthAdminCommand): Promise<void> {
    return this.transactionKernel.applicationAuthAdminAudit.append(record);
  }

  @SideEffectStep({ retry: { maxAttempts: 3, intervalSeconds: 1, backoffRate: 2 } })
  private invalidate(input: ApplicationUserDeleteInput, deletedAt: string): Promise<void> {
    return this.transactionKernel.applicationAuthLiveStateInvalidation.publishRequired(
      createApplicationAuthLiveStateInvalidationEvent(
        { kind: "user", applicationId: input.applicationId, userId: input.userId },
        deletedAt,
      ),
    );
  }

  @ChildWorkflowStep()
  private publish(
    input: ApplicationUserDeleteInput,
    deletedAt: string,
    context: CommandContext,
  ): Promise<void> {
    const { applicationId, organizationId, userId } = input;
    return emitIamEvent(
      this.broker,
      {
        eventType: "applicationUserDeleted",
        payload: { applicationId, applicationUserId: userId, deletedAt },
        context: { organizationId },
        subject: { type: "applicationUser", id: userId },
        emitKey: `application-user:${applicationId}:${userId}:applicationUserDeleted`,
      },
      {
        source: "workflow",
        workflowId: context.commandId,
        stepId: "applicationUserDeleted",
        callId: userId,
        organizationId,
      },
      { workflowContext: eventWorkflowContext(organizationId, context), restartOnFailure: true },
    );
  }
}

function requireServiceCommand(
  input: ApplicationUserDeleteInput,
  context: WorkflowExecutionContext | undefined,
): asserts context is CommandContext {
  if (
    !context?.commandId ||
    context.callerService !== "iam" ||
    context.authorization ||
    context.scope.kind !== "organization" ||
    context.scope.organizationId !== input.organizationId
  ) {
    throw new KernelError("Verified service command required", "FORBIDDEN");
  }
}

function deletionAttempt(
  input: ApplicationUserDeleteInput,
  commandId: string,
  requestedAt: string,
): ApplicationAuthAdminCommand {
  const commandAttemptId = uuidv5(
    JSON.stringify(["iam.applicationUserDelete", commandId]),
    uuidv5.URL,
  );
  return {
    recordId: commandAttemptId,
    commandAttemptId,
    schemaVersion: 1,
    occurredAt: requestedAt,
    category: "application_auth_admin",
    action: "application_user_privacy_delete",
    outcome: "started",
    reasonCategory: "started",
    actorType: "external_service",
    actorId: input.requestedBy,
    organizationId: input.organizationId,
    applicationId: input.applicationId,
    targetType: "application_user",
    targetId: input.userId,
    requestId: input.requestId,
    safeDiff: {},
  };
}

function deletionResult(
  attempt: ApplicationAuthAdminCommand,
  removed: boolean,
): ApplicationAuthAdminCommand {
  return {
    ...attempt,
    recordId: uuidv5("result", attempt.commandAttemptId),
    outcome: "success",
    reasonCategory: "success",
    safeDiff: removed ? { changedFields: ["status", "sessions", "linkedAccount"] } : {},
  };
}
