import { Inject, Injectable } from "@nestjs/common";
import { ServiceLinkedResourceAuthorizationError } from "@zaytra/rbac";
import {
  AggregateUpdateWorkflow,
  ChildWorkflowStep,
  DBOS,
  eventWorkflowContext,
  InjectBroker,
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
  ApplicationUpdateChanges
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
    return this.kernel.runWithWorkflowContext(
      input.context,
      () => this.executeAggregateUpdate(input),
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
    return operations.map(({ position }) => ({ positions: [position] }));
  }

  protected async applyPlanItem(
    input: ApplicationUpdateWorkflowInput,
    item: AggregateOperationPlanItem,
  ): Promise<ReadonlyMap<number, ApplicationUpdateStepResult>> {
    if (item.positions.length !== 1) {
      throw new Error("Application operations are applied independently");
    }
    const position = item.positions[0]!;
    const result = await this.applyOperation(input.operations[position]!, input, position);
    return new Map([[position, result]]);
  }

  private async applyOperation(
    operation: ApplicationUpdateOperation,
    input: ApplicationUpdateWorkflowInput,
    position: number,
  ): Promise<ApplicationUpdateStepResult> {
    const deferred = getContext().deferredApplicationAdminSideEffects;
    if (!deferred) {
      throw new Error("Deferred application side-effect collector is required");
    }
    deferred.invalidations.length = 0;
    deferred.statusChanges.length = 0;
    try {
      return await this.applyOperationTransaction(operation, input, position);
    } catch (error) {
      deferred.invalidations.length = 0;
      deferred.statusChanges.length = 0;
      let operationError = mapApplicationUpdateError(error);
      if (operationError.code !== "ADMIN_AUDIT_UNAVAILABLE") {
        try {
          await this.recordOperationFailure(operation, input, operationError);
        } catch (auditError) {
          operationError = mapApplicationUpdateError(auditError);
        }
      }
      return {
        result: {
          type: operation.type,
          applied: false,
          errors: [operationError],
        },
        changes: { appliedOperationPositions: [], invalidations: [], statusChanges: [] },
      };
    }
  }

  @TransactionalStep()
  private async applyOperationTransaction(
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
    if (!deferred) {
      throw new Error("Deferred application side-effect collector is required");
    }
    return {
      result: { ...result, type: operation.type, applied: true, errors: [] },
      changes: {
        appliedOperationPositions: [position],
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
  private async recordOperationFailure(
    operation: ApplicationUpdateOperation,
    input: ApplicationUpdateWorkflowInput,
    error: UserError,
  ): Promise<void> {
    const audit = operationFailureAudit(operation);
    await this.kernel.applicationAuthAdminManagement.recordRejectedGraphqlMutation(
      {
        action: audit.action,
        targetType: audit.targetType,
        organizationId: input.organizationId,
        applicationId: input.applicationId,
        targetId: audit.targetId,
        reasonCategory: operationFailureReason(error.code ?? "INTERNAL_ERROR"),
      },
      input.actor,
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
  ): Promise<ApplicationUpdateWorkflowResult> {
    if (changes.invalidations.length > 0) {
      await this.publishInvalidations(changes.invalidations, input.context.requestTimestamp);
    }
    await changes.statusChanges.reduce(
      (previous, change) => previous.then(() => this.publishStatusChange(change)),
      Promise.resolve(),
    );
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
        this.kernel.applicationAuth.invalidate(invalidation.applicationId);
        await this.kernel.applicationAuthLiveStateInvalidation.publishRequired(
          createApplicationAuthLiveStateInvalidationEvent(
            invalidation,
            () => new Date(requestTimestamp),
          ),
        );
      }),
    );
  }

  @ChildWorkflowStep()
  private async publishStatusChange(change: ApplicationUserStatusChange): Promise<void> {
    await this.broker.runWorkflow(
      "iam.applicationUserStatusChangedEvent",
      change,
      {
        source: "workflow",
        workflowId: DBOS.workflowID!,
        stepId: "applicationUserStatusChangedEvent",
        callId: `${change.position}:${change.applicationUserId}`,
        organizationId: change.organizationId,
      },
      { workflowContext: eventWorkflowContext(change.organizationId) },
    );
  }
}

function mapApplicationUpdateError(error: unknown): UserError {
  if (
    error instanceof ApplicationAuthAdminManagementError ||
    error instanceof ApplicationOAuthClientManagementError ||
    error instanceof ServiceLinkedResourceAuthorizationError
  ) {
    const internal =
      error.code === "INTERNAL_ERROR" || error.code === "OAUTH_CLIENT_INTERNAL_ERROR";
    return {
      code: internal ? "INTERNAL_ERROR" : error.code,
      message: internal ? "Application operation failed" : error.message,
      field: null,
    };
  }
  return { code: "INTERNAL_ERROR", message: "Application operation failed", field: null };
}

function operationFailureAudit(operation: ApplicationUpdateOperation): {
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
    case "oauthClientCreate":
      return { action: "oauth_client_create", targetType: "oauth_client" };
    case "oauthClientUpdate":
      return oauthClientFailureAudit("oauth_client_update", operation.command.clientId);
    case "oauthClientEnabledSet":
      return oauthClientFailureAudit("oauth_client_enabled_set", operation.command.clientId);
    case "oauthClientSkipConsentSet":
      return oauthClientFailureAudit("oauth_client_skip_consent_set", operation.command.clientId);
    case "oauthClientSecretRotate":
      return oauthClientFailureAudit("oauth_client_secret_rotate", operation.command.clientId);
    case "oauthClientArchive":
      return oauthClientFailureAudit("oauth_client_archive", operation.command.clientId);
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
): ReturnType<typeof operationFailureAudit> {
  return { action, targetType: "provider", targetId };
}

function oauthClientFailureAudit(
  action: ApplicationAuthAdminAuditAction,
  targetId: string,
): ReturnType<typeof operationFailureAudit> {
  return { action, targetType: "oauth_client", targetId };
}

function applicationUserFailureAudit(
  action: ApplicationAuthAdminAuditAction,
  targetId: string,
): ReturnType<typeof operationFailureAudit> {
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
