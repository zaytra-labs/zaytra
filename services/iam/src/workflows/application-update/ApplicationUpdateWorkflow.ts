import { fromEpochMilliseconds } from "@zaytra/drizzle-query/time";
import { z } from "zod";
import { v5 as uuidv5 } from "uuid";
import { CommandEffects } from "../CommandEffects.js";
import { Inject, Injectable } from "@nestjs/common";
import { ServiceLinkedResourceAuthorizationError } from "@zaytra/rbac";
import {
  AggregateUpdateWorkflow,
  ChildWorkflowStep,
  eventWorkflowContext,
  InjectBroker,
  KernelError,
  toOperationError,
  ServiceBroker,
  SideEffectStep,
  Workflow,
  type WorkflowExecutionContext,
  type AggregateOperationPlanItem,
  type AggregateOperationRef,
  type AggregatePrevalidation,
  type DurableStepResult,
  type UserError,
} from "@zaytra/service-runtime";
import { Kernel } from "../../kernel/Kernel.js";
import { getContext } from "../../context/index.js";
import { ApplicationAuthAdminManagementError } from "../../services/ApplicationAuthAdminManagementService.js";
import type { ApplicationAuthAdminAuditTargetType } from "../../services/ApplicationAuthAdminManagementService.js";
import type {
  ApplicationAuthAdminAuditAction,
  ApplicationAuthAdminCommand,
  ApplicationAuthAdminAuditSafeDiff,
  ApplicationAuthAdminAuditReasonCategory,
} from "../../services/ApplicationAuthAdminAuditPort.js";
import { ApplicationOAuthClientManagementError } from "../../services/ApplicationOAuthClientManagementService.js";
import { TransactionalStep } from "../IamTransactionalStep.js";
import { createApplicationAuthLiveStateInvalidationEvent } from "../../events/application-auth/index.js";
import type {
  ApplicationUpdateChanges,
  ApplicationUpdateOperation,
  ApplicationUpdateOperationResult,
  ApplicationUpdateWorkflowInput,
  ApplicationUpdateWorkflowResult,
  ApplicationUpdateInvalidation,
  ApplicationUserStatusChange,
} from "./dto/index.js";
import { ApplicationUpdateOperationScript } from "./scripts/index.js";

type ApplicationUpdateStepResult = DurableStepResult<
  ApplicationUpdateOperationResult,
  ApplicationUpdateChanges & { appliedDiff: ApplicationAuthAdminAuditSafeDiff }
>;

@Injectable()
export class ApplicationUpdateWorkflow extends AggregateUpdateWorkflow<
  ApplicationUpdateWorkflowInput,
  ApplicationUpdateOperation,
  ApplicationUpdateOperationResult,
  ApplicationUpdateChanges,
  ApplicationUpdateWorkflowResult
> {
  constructor(
    @InjectBroker("iam") broker: ServiceBroker,
    @Inject(Kernel) private readonly kernel: Kernel,
  ) {
    super(broker);
  }

  get transactionKernel(): Kernel {
    return this.kernel;
  }

  @Workflow("applicationUpdate")
  run(
    input: ApplicationUpdateWorkflowInput,
    workflowContext?: WorkflowExecutionContext,
  ): Promise<ApplicationUpdateWorkflowResult> {
    const auth = workflowContext?.authorization;
    if (
      !auth ||
      auth.kind !== "tenant" ||
      auth.subject !== input.actor.id ||
      auth.subject !== input.context.userId ||
      auth.organizationId !== input.organizationId ||
      input.context.organizationId !== input.organizationId ||
      workflowContext?.scope.kind !== "organization" ||
      workflowContext.scope.organizationId !== input.organizationId ||
      workflowContext.scope.projectId !== undefined ||
      auth.projectId !== undefined
    ) {
      throw new KernelError("Verified application workflow context required", "UNAUTHENTICATED");
    }
    return this.kernel.runWithWorkflowContext(
      input.context,
      () => this.executeAggregateUpdate(input, workflowContext),
      workflowContext,
      { deferApplicationAdminSideEffects: true },
    );
  }

  protected operations(input: ApplicationUpdateWorkflowInput) {
    return input.operations;
  }

  protected async prevalidateAggregate(
    input: ApplicationUpdateWorkflowInput,
  ): Promise<AggregatePrevalidation> {
    const userErrors: UserError[] = [];
    if (input.operations.length === 0) {
      userErrors.push({
        code: "INVALID_INPUT",
        message: "At least one application operation is required",
        field: ["operations"],
      });
    }
    if (
      input.operations.some(
        ({ command }) =>
          command.organizationId !== input.organizationId ||
          command.applicationId !== input.applicationId,
      )
    ) {
      userErrors.push({
        code: "INVALID_SCOPE",
        message: "Application operation scope does not match the aggregate",
        field: ["operations"],
      });
    }
    return { valid: userErrors.length === 0, errorsByOperationIndex: {}, userErrors };
  }

  protected planOperations(
    operations: readonly AggregateOperationRef<ApplicationUpdateOperation>[],
  ): readonly AggregateOperationPlanItem[] {
    // A redirect change can also provision a web client. All configuration changes share
    // a commit, while individual user administration requests have independent outcomes.
    const plan: { positions: number[] }[] = [];
    let configuration: number[] | undefined;
    for (const { operation, position } of operations) {
      if (operation.type.startsWith("user")) {
        plan.push({ positions: [position] });
        configuration = undefined;
      } else {
        if (!configuration) {
          configuration = [];
          plan.push({ positions: configuration });
        }
        configuration.push(position);
      }
    }
    return plan;
  }

  protected async applyPlanItem(
    input: ApplicationUpdateWorkflowInput,
    item: AggregateOperationPlanItem,
    registry?: WorkflowExecutionContext,
  ): Promise<ReadonlyMap<number, ApplicationUpdateStepResult>> {
    const positions = item.positions;
    const key = "applicationUpdate:" + positions[0];
    if (!registry?.commandId) {
      throw new Error("Missing application command ID");
    }
    const attempts = positions.map((position) =>
      administrativeAttempt(input, registry.commandId!, position),
    );
    await this.reportAdministration(attempts);
    let steps: ApplicationUpdateStepResult[];
    try {
      steps = await this.applyGroup(input, positions, registry, key);
    } catch (error) {
      const failure = toOperationError(error);
      if (failure.code !== "APPLICATION_GROUP_REJECTED" || failure.retryable) {
        throw error;
      }
      const details = z
        .strictObject({
          position: z.number().int().nonnegative(),
          code: z.string().min(1),
          message: z.string(),
        })
        .parse(failure.details);
      if (!positions.includes(details.position)) {
        throw error;
      }
      steps = await this.recordRejection(input, positions, registry, key, details);
    }
    if (
      steps.length !== positions.length ||
      steps.some((step, i) => step.result.type !== input.operations[positions[i]!]!.type)
    ) {
      throw new Error("Invalid application command outcome");
    }
    await this.reportAdministration(
      attempts.map((attempt, i) => administrativeResult(attempt, steps[i]!)),
    );
    return new Map(positions.map((position, i) => [position, steps[i]!]));
  }

  @SideEffectStep({ retry: { maxAttempts: 3, intervalSeconds: 1, backoffRate: 2 } })
  private async reportAdministration(records: ApplicationAuthAdminCommand[]) {
    for (const record of records) {
      await this.kernel.applicationAuthAdminAudit.append(record);
    }
  }

  // Persist the tenant binding in the same transaction, including rejected groups.
  private bindOrganization(ctx: WorkflowExecutionContext | undefined, organizationId: string) {
    return this.kernel.repository.commandResults.once(
      ctx,
      "applicationUpdate.target",
      async () => organizationId,
    );
  }

  @TransactionalStep()
  private applyGroup(
    input: ApplicationUpdateWorkflowInput,
    positions: readonly number[],
    registry: WorkflowExecutionContext | undefined,
    key: string,
  ): Promise<ApplicationUpdateStepResult[]> {
    return this.kernel.repository.commandResults.once(
      registry,
      key,
      async () => {
        await this.bindOrganization(registry, input.organizationId);
        const deferred = getContext().deferredApplicationAdminSideEffects;
        if (!deferred) {
          throw new Error("Missing application side-effect collector");
        }
        const steps: ApplicationUpdateStepResult[] = [];
        for (const position of positions) {
          try {
            steps.push(await this.applyOperation(input.operations[position]!, input, position));
          } catch (error) {
            // Classify before leaving the transaction. Only a known refusal becomes a public result.
            const refusal = applicationRefusal(error);
            if (!refusal) {
              throw error;
            }
            throw new KernelError("Application group rejected", "APPLICATION_GROUP_REJECTED", {
              position,
              ...refusal,
            });
          } finally {
            delete deferred.appliedDiff;
            deferred.invalidations.length = 0;
            deferred.statusChanges.length = 0;
          }
        }
        return steps;
      },
      persistApplicationOutcome,
    );
  }

  private async applyOperation(
    operation: ApplicationUpdateOperation,
    input: ApplicationUpdateWorkflowInput,
    position: number,
  ): Promise<ApplicationUpdateStepResult> {
    const result = await this.kernel.runScript(
      ApplicationUpdateOperationScript,
      { operation, actor: input.actor },
      input.context,
    );
    const deferred = getContext().deferredApplicationAdminSideEffects;
    if (!deferred?.appliedDiff) {
      throw new Error("Missing application command change");
    }
    return {
      result: { ...result, type: operation.type, applied: true, errors: [] },
      changes: {
        appliedOperationPositions: [position],
        appliedDiff: deferred.appliedDiff,
        invalidations: deferred.invalidations.splice(0),
        statusChanges: deferred.statusChanges.splice(0).map((change) => ({
          position,
          organizationId: change.organizationId,
          applicationId: change.applicationId,
          applicationUserId: change.applicationUserId,
          previousStatus: change.previousStatus,
          status: change.status,
          changedAt: change.changedAt,
        })),
      },
    };
  }

  @TransactionalStep()
  private recordRejection(
    input: ApplicationUpdateWorkflowInput,
    positions: readonly number[],
    registry: WorkflowExecutionContext | undefined,
    key: string,
    refusal: { position: number; code: string; message: string },
  ): Promise<ApplicationUpdateStepResult[]> {
    return this.kernel.repository.commandResults.once<ApplicationUpdateStepResult[]>(
      registry,
      key,
      async () => {
        await this.bindOrganization(registry, input.organizationId);
        return positions.map((position) => ({
          result: {
            type: input.operations[position]!.type,
            applied: false,
            errors: [
              {
                field: null,
                ...groupError(position, refusal),
              },
            ],
          },
          changes: null,
        }));
      },
    );
  }

  protected initialChanges(): ApplicationUpdateChanges {
    return { appliedOperationPositions: [], invalidations: [], statusChanges: [] };
  }

  protected mergeChanges(
    target: ApplicationUpdateChanges,
    source: ApplicationUpdateChanges | null,
  ): ApplicationUpdateChanges {
    return {
      appliedOperationPositions: [
        ...target.appliedOperationPositions,
        ...(source?.appliedOperationPositions ?? []),
      ],
      invalidations: [...target.invalidations, ...(source?.invalidations ?? [])],
      statusChanges: [...target.statusChanges, ...(source?.statusChanges ?? [])],
    };
  }

  protected hasActualChanges(changes: ApplicationUpdateChanges): boolean {
    return changes.appliedOperationPositions.length > 0;
  }

  protected prevalidationFailure(
    input: ApplicationUpdateWorkflowInput,
    validation: AggregatePrevalidation,
  ): ApplicationUpdateWorkflowResult {
    const errors = validation.userErrors as UserError[];
    return {
      application: null,
      operationResults: input.operations.map((operation) => ({
        type: operation.type,
        applied: false,
        errors,
      })),
      userErrors: errors,
    };
  }

  protected async successResult(
    input: ApplicationUpdateWorkflowInput,
    operationResults: readonly ApplicationUpdateOperationResult[],
    changes: ApplicationUpdateChanges,
    registry?: WorkflowExecutionContext,
  ): Promise<ApplicationUpdateWorkflowResult> {
    const effects = new CommandEffects(this.transactionKernel, registry);
    if (changes.invalidations.length > 0) {
      await effects.run("invalidate", () =>
        this.publishInvalidations(changes.invalidations, input.context.requestTimestamp),
      );
    }
    for (const change of changes.statusChanges) {
      await effects.run("status:" + change.position, () =>
        this.publishStatusChange(change, registry!),
      );
    }
    return {
      application: this.hasActualChanges(changes)
        ? { organizationId: input.organizationId, applicationId: input.applicationId }
        : null,
      operationResults,
      userErrors: operationResults.flatMap((result) => result.errors),
    };
  }

  @SideEffectStep({ retry: { maxAttempts: 3, intervalSeconds: 1, backoffRate: 2 } })
  private async publishInvalidations(
    invalidations: readonly ApplicationUpdateInvalidation[],
    requestTimestamp: number,
  ): Promise<void> {
    await Promise.all(
      invalidations.map(async (invalidation) => {
        await this.kernel.applicationAuthLiveStateInvalidation.publishRequired(
          createApplicationAuthLiveStateInvalidationEvent(
            invalidation,
            fromEpochMilliseconds(requestTimestamp),
          ),
        );
      }),
    );
  }

  @ChildWorkflowStep()
  private async publishStatusChange(
    change: ApplicationUserStatusChange,
    execution: WorkflowExecutionContext,
  ): Promise<void> {
    await this.broker.runWorkflow(
      "iam.applicationUserStatusChangedEvent",
      change,
      {
        source: "workflow",
        workflowId: execution.commandId!,
        stepId: "applicationUserStatusChangedEvent",
        callId: `${change.position}:${change.applicationUserId}`,
        organizationId: change.organizationId,
      },
      { workflowContext: eventWorkflowContext(change.organizationId, execution) },
    );
  }
}

/** A command receipt never retains the cleartext returned by provisioning or rotation. */
export function persistApplicationOutcome(
  steps: ApplicationUpdateStepResult[],
): ApplicationUpdateStepResult[] {
  return steps.map((step) => {
    if (!("clientSecret" in step.result)) {
      return step;
    }
    const { clientSecret: _secret, ...result } = step.result;
    return { result, changes: step.changes };
  });
}

function applicationRefusal(error: unknown) {
  if (
    error instanceof ApplicationAuthAdminManagementError ||
    error instanceof ApplicationOAuthClientManagementError ||
    error instanceof ServiceLinkedResourceAuthorizationError
  ) {
    if (
      error.code === "INTERNAL_ERROR" ||
      error.code === "OAUTH_CLIENT_INTERNAL_ERROR" ||
      error.code === "ADMIN_AUDIT_UNAVAILABLE"
    ) {
      return undefined;
    }
    return { code: error.code, message: error.message };
  }
  return undefined;
}

// Neither reporting step receives the raw operation input or OAuth client secrets.
// A recovery of the same command and position always addresses the same receipts.
function administrativeAttempt(
  input: ApplicationUpdateWorkflowInput,
  commandId: string,
  position: number,
): ApplicationAuthAdminCommand {
  const operation = input.operations[position]!;
  const commandAttemptId = uuidv5(
    JSON.stringify(["iam.applicationUpdate", commandId, position]),
    uuidv5.URL,
  );
  return {
    ...operationAudit(operation),
    recordId: commandAttemptId,
    commandAttemptId,
    schemaVersion: 1,
    occurredAt: fromEpochMilliseconds(input.context.requestTimestamp),
    category: "application_auth_admin",
    actorId: input.actor.id,
    actorType: "platform_admin",
    applicationId: input.applicationId,
    organizationId: input.organizationId,
    requestId: input.actor.requestId,
    safeDiff: {},
    outcome: "started",
    reasonCategory: "started",
  };
}

function administrativeResult(
  attempt: ApplicationAuthAdminCommand,
  step: ApplicationUpdateStepResult,
): ApplicationAuthAdminCommand {
  const code = step.result.errors[0]?.code;
  const applied = step.result.applied;
  if (applied !== !!step.changes || (!applied && !code)) {
    throw new Error("Incomplete application command result");
  }
  let reasonCategory: ApplicationAuthAdminCommand["reasonCategory"] = "success";
  if (code === "BATCH_ROLLED_BACK") {
    reasonCategory = "rolled_back";
  } else if (code === "BATCH_SKIPPED") {
    reasonCategory = "skipped";
  } else if (!applied) {
    reasonCategory = operationFailureReason(code!);
  }
  return {
    ...attempt,
    recordId: uuidv5("result", attempt.commandAttemptId),
    targetId: attempt.targetId ?? step.result.entityId,
    safeDiff: step.changes?.appliedDiff ?? {},
    outcome: applied ? "success" : "failure",
    reasonCategory,
  };
}

function operationAudit(operation: ApplicationUpdateOperation): {
  action: ApplicationAuthAdminAuditAction;
  targetType: ApplicationAuthAdminAuditTargetType;
  targetId?: string;
} {
  switch (operation.type) {
    case "fields":
      return { action: "application_update", targetType: "application" };
    case "lifecycle":
      return { action: "application_archive", targetType: "application" };
    case "authentication":
      return { action: "auth_configuration_update", targetType: "auth_configuration" };
    case "authenticationRealm":
      return { action: "auth_realm_enabled_set", targetType: "auth_configuration" };
    case "authenticationMethod":
      return {
        action: "auth_method_update",
        targetType: "auth_method",
        targetId: operation.command.methodId,
      };
    case "providerConfigure":
      return providerFailureAudit("provider_configure", operation.command.provider);
    case "providerUpdate":
      return providerFailureAudit("provider_update", operation.command.provider);
    case "providerCredentialsRotate":
      return providerFailureAudit("provider_credentials_rotate", operation.command.provider);
    case "providerCredentialsDelete":
      return providerFailureAudit("provider_credentials_delete", operation.command.provider);
    case "webClientProvision":
      return { action: "oauth_client_create", targetType: "oauth_client" };
    case "oauthClientUpdate":
      return oauthClientFailureAudit("oauth_client_update", operation.command.clientId);
    case "oauthClientEnabledSet":
      return oauthClientFailureAudit("oauth_client_enabled_set", operation.command.clientId);
    case "oauthClientSecretRotate":
      return oauthClientFailureAudit("oauth_client_secret_rotate", operation.command.clientId);
    case "userBlock":
      return applicationUserFailureAudit("application_user_block", operation.command.userId);
    case "userUnblock":
      return applicationUserFailureAudit("application_user_unblock", operation.command.userId);
    case "userSessionsRevoke":
      return applicationUserFailureAudit(
        "application_user_sessions_revoke_all",
        operation.command.userId,
      );
    case "userAccountUnlink":
      return {
        action: "application_user_account_unlink",
        targetType: "linked_account",
        targetId: operation.command.accountId,
      };
  }
}

function providerFailureAudit(
  action: ApplicationAuthAdminAuditAction,
  targetId: string,
): ReturnType<typeof operationAudit> {
  return { action, targetType: "provider", targetId };
}

function oauthClientFailureAudit(
  action: ApplicationAuthAdminAuditAction,
  targetId: string,
): ReturnType<typeof operationAudit> {
  return { action, targetType: "oauth_client", targetId };
}

function applicationUserFailureAudit(
  action: ApplicationAuthAdminAuditAction,
  targetId: string,
): ReturnType<typeof operationAudit> {
  return { action, targetType: "application_user", targetId };
}

function operationFailureReason(code: string): ApplicationAuthAdminAuditReasonCategory {
  if (code === "FORBIDDEN") {
    return "authorization";
  }
  if (code === "ADMIN_AUDIT_UNAVAILABLE") {
    return "audit_unavailable";
  }
  if (code === "INTERNAL_ERROR" || code === "OAUTH_CLIENT_INTERNAL_ERROR") {
    return "internal_error";
  }
  if (code.includes("URI")) {
    return "invalid_uri";
  }
  if (code.includes("FIRST_PARTY")) {
    return "first_party_required";
  }
  if (code.includes("OAUTH_CLIENT") && code.includes("NOT_FOUND")) {
    return "client_not_found";
  }
  if (code.includes("NOT_FOUND")) {
    return "target_not_found";
  }
  if (code.includes("STATE")) {
    return "invalid_target_state";
  }
  return "invalid_input";
}

function groupError(
  position: number,
  refusal: { position: number; code: string; message: string },
) {
  if (position === refusal.position) {
    return { code: refusal.code, message: refusal.message };
  }
  return position < refusal.position
    ? { code: "BATCH_ROLLED_BACK", message: "Application changes were rolled back" }
    : { code: "BATCH_SKIPPED", message: "Application changes were skipped" };
}
