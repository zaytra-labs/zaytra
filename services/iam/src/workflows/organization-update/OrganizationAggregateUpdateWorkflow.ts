import { Inject, Injectable } from "@nestjs/common";
import type { Media } from "@zaytra/broker-contracts";
import { GlobalIdEntity } from "@zaytra/graphql-global-id";
import { aggregateMutationAudit } from "@zaytra/event-contracts";
import {
  eventWorkflowContext,
  AggregateUpdateWorkflow,
  ChildWorkflowStep,
  commitWorkflowCompensations,
  DBOS,
  InjectBroker,
  RetryableError,
  ServiceBroker,
  SideEffectStep,
  Workflow,
  WorkflowStep,
  type WorkflowExecutionContext,
  type AggregateOperationPlanItem,
  type AggregateOperationRef,
  type AggregatePrevalidation,
  type DurableStepResult,
  type UserError,
  emitEvent,
} from "@zaytra/service-runtime";
import { getContext } from "../../context/index.js";
import { Kernel } from "../../kernel/Kernel.js";
import { BatchAuthorizeScript } from "../../scripts/organization/BatchAuthorizeScript.js";
import { MemberAccessRemoveScript } from "../../scripts/organization/MemberAccessRemoveScript.js";
import { MemberInviteScript } from "../../scripts/organization/MemberInviteScript.js";
import { MemberRemoveScript } from "../../scripts/organization/MemberRemoveScript.js";
import {
  MemberRoleChangeScript,
  type MemberRoleChangeScriptParams,
} from "../../scripts/organization/MemberRoleChangeScript.js";
import { OwnershipTransferScript } from "../../scripts/organization/OwnershipTransferScript.js";
import type { AuthorizationRequest } from "../../scripts/organization/dto/BatchAuthorizeDto.js";
import type { MemberRoleChangeResult } from "../../scripts/organization/dto/MemberRoleChangeDto.js";
import { TransactionalStep } from "../IamTransactionalStep.js";
import type {
  OrganizationAuditChange,
  OrganizationAuditOperation,
  OrganizationAggregateUpdateWorkflowInput,
  OrganizationAggregateUpdateWorkflowResult,
  OrganizationUpdateChanges,
  OrganizationUpdateOperation,
  OrganizationUpdateOperationResult,
  OrganizationUpdateReadResult,
  OrganizationUpdateResult,
} from "./dto/index.js";
import {
  OrganizationMemberRoleReadScript,
  OrganizationOwnerReadScript,
  OrganizationUpdateReadScript,
  OrganizationUpdateScript,
} from "./scripts/index.js";

const MEDIA_RETRY = { maxAttempts: 3, intervalSeconds: 1, backoffRate: 2 } as const;

type OrganizationUpdateStepResult = DurableStepResult<
  OrganizationUpdateOperationResult,
  OrganizationUpdateChanges
>;

@Injectable()
export class OrganizationUpdateWorkflow extends AggregateUpdateWorkflow<
  OrganizationAggregateUpdateWorkflowInput,
  OrganizationUpdateOperation,
  OrganizationUpdateOperationResult,
  OrganizationUpdateChanges,
  OrganizationAggregateUpdateWorkflowResult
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

  @Workflow("organizationUpdate")
  run(
    input: OrganizationAggregateUpdateWorkflowInput,
    workflowContext?: WorkflowExecutionContext,
  ): Promise<OrganizationAggregateUpdateWorkflowResult> {
    if (!workflowContext) {
      throw new Error("Workflow authorization context is required");
    }
    return this.kernel.runWithWorkflowContext(
      input.context,
      () => this.executeAggregateUpdate(input, workflowContext),
      workflowContext,
    );
  }

  protected operations(input: OrganizationAggregateUpdateWorkflowInput) {
    return input.operations;
  }

  @WorkflowStep()
  protected async prevalidateAggregate(
    input: OrganizationAggregateUpdateWorkflowInput,
  ): Promise<AggregatePrevalidation> {
    const userErrors: UserError[] = [];
    if (input.operations.length === 0) {
      userErrors.push({
        code: "INVALID_INPUT",
        message: "At least one organization operation is required",
        field: ["operations"],
      });
    }
    if (input.operations.some(({ command }) => command.organizationId !== input.organizationId)) {
      userErrors.push({
        code: "INVALID_SCOPE",
        message: "Organization operation scope does not match the aggregate",
        field: ["operations"],
      });
    }
    if (userErrors.length > 0) {
      return { valid: false, errorsByOperationIndex: {}, userErrors };
    }

    const authorization = getContext().workflowAuthorization;
    if (
      !authorization ||
      authorization.kind !== "admin" ||
      authorization.organizationId !== input.organizationId ||
      authorization.subject !== input.context.userId
    ) {
      const error: UserError = {
        code: "UNAUTHENTICATED",
        message: "Verified workflow authorization is required",
        field: null,
      };
      return { valid: false, errorsByOperationIndex: {}, userErrors: [error] };
    }

    const authorizationResult = await this.kernel.runScript(
      BatchAuthorizeScript,
      {
        organizationId: input.organizationId,
        requests: input.operations.map((operation) =>
          operationAuthorization(operation, authorization.subject),
        ),
      },
      input.context,
    );
    if (authorizationResult.results.length !== input.operations.length) {
      throw new Error("Organization operation authorization result mismatch");
    }

    const errorsByOperationIndex: Record<number, readonly UserError[]> = {};
    authorizationResult.results.forEach((allowed, index) => {
      if (allowed) {
        return;
      }
      const error: UserError = {
        code: "FORBIDDEN",
        message: "Operation is not authorized",
        field: [...input.operations[index]!.fieldPath],
      };
      errorsByOperationIndex[index] = [error];
      userErrors.push(error);
    });
    return {
      valid: userErrors.length === 0,
      errorsByOperationIndex,
      userErrors,
    };
  }

  protected planOperations(
    operations: readonly AggregateOperationRef<OrganizationUpdateOperation>[],
  ): readonly AggregateOperationPlanItem[] {
    return operations.map(({ position }) => ({ positions: [position] }));
  }

  protected async applyPlanItem(
    input: OrganizationAggregateUpdateWorkflowInput,
    item: AggregateOperationPlanItem,
  ): Promise<ReadonlyMap<number, OrganizationUpdateStepResult>> {
    if (item.positions.length !== 1) {
      throw new Error("Organization operations are applied independently");
    }
    const position = item.positions[0]!;
    const operation = input.operations[position]!;
    const result =
      operation.type === "fields"
        ? await this.applyFieldsOperation(input, operation, position)
        : await this.applyDatabaseOperation(input, operation, position);
    return new Map([[position, result]]);
  }

  private async applyFieldsOperation(
    input: OrganizationAggregateUpdateWorkflowInput,
    operation: Extract<OrganizationUpdateOperation, { readonly type: "fields" }>,
    position: number,
  ): Promise<OrganizationUpdateStepResult> {
    const before = await this.readOrganization(input, operation.command.organizationId);
    if (!before.found) {
      return failedOperation(operation, [
        { code: "NOT_FOUND", message: "Organization not found", field: ["organizationId"] },
      ]);
    }
    const logoChanged =
      operation.command.nextLogoId !== undefined && before.logoId !== operation.command.nextLogoId;
    let nextLogoLinked = false;
    if (logoChanged && operation.command.nextLogoId) {
      const linkResult = await this.linkLogoBackRef(
        input.organizationId,
        operation.command.nextLogoId,
      );
      if (!linkResult.success) {
        return failedOperation(operation, [mediaLinkError(linkResult, operation.fieldPath)]);
      }
      nextLogoLinked = true;
    }

    const result = await this.applyFieldsTransaction(input, operation, position, before);
    if (result.result.errors.length > 0) {
      if (nextLogoLinked && operation.command.nextLogoId) {
        await this.cleanupLogoBackRef(input.organizationId, operation.command.nextLogoId);
      }
      return result;
    }

    commitWorkflowCompensations();
    if (logoChanged && before.logoId) {
      await this.unlinkLogoBackRef(input.organizationId, before.logoId);
    }
    return result;
  }

  @WorkflowStep()
  private readOrganization(
    input: OrganizationAggregateUpdateWorkflowInput,
    organizationId: string,
  ): Promise<OrganizationUpdateReadResult> {
    return this.kernel.runScript(OrganizationUpdateReadScript, { organizationId }, input.context);
  }

  @TransactionalStep()
  private async applyFieldsTransaction(
    input: OrganizationAggregateUpdateWorkflowInput,
    operation: Extract<OrganizationUpdateOperation, { readonly type: "fields" }>,
    position: number,
    before: OrganizationUpdateReadResult,
  ): Promise<OrganizationUpdateStepResult> {
    if (!fieldsWouldChange(operation, before)) {
      return noOp(operation);
    }
    const { context: _context, nextLogoId: _nextLogoId, ...params } = operation.command;
    const result = await this.kernel.runScript(OrganizationUpdateScript, params, input.context);
    const errors = prefixOperationErrors(result.userErrors, operation);
    if (!result.organization || errors.length > 0) {
      return failedOperation(operation, errors);
    }
    const auditOperation = fieldsAuditOperation(operation, position, before, result);
    return appliedOperation(operation, result.organization.id, undefined, auditOperation, []);
  }

  @TransactionalStep()
  private async applyDatabaseOperation(
    input: OrganizationAggregateUpdateWorkflowInput,
    operation: Exclude<OrganizationUpdateOperation, { readonly type: "fields" }>,
    position: number,
  ): Promise<OrganizationUpdateStepResult> {
    switch (operation.type) {
      case "ownership": {
        const previousOwner = await this.kernel.runScript(
          OrganizationOwnerReadScript,
          { organizationId: input.organizationId },
          input.context,
        );
        if (previousOwner.userId === operation.command.newOwnerId) {
          return noOp(operation);
        }
        const result = await this.kernel.runScript(
          OwnershipTransferScript,
          operation.command,
          input.context,
        );
        const errors = prefixOperationErrors(result.userErrors, operation);
        if (!result.success || errors.length > 0) {
          return failedOperation(operation, errors);
        }
        return appliedOperation(
          operation,
          operation.command.newOwnerId,
          undefined,
          ownershipAuditOperation(operation, position),
          [previousOwner.userId, operation.command.newOwnerId].flatMap((id) => (id ? [id] : [])),
        );
      }
      case "memberInvite": {
        const result = await this.kernel.runScript(
          MemberInviteScript,
          { ...operation.command, invitedBy: input.context.userId },
          input.context,
        );
        const errors = prefixOperationErrors(result.userErrors, operation);
        if (!result.member || errors.length > 0) {
          return failedOperation(operation, errors);
        }
        return appliedOperation(
          operation,
          result.member.userId,
          result.member,
          memberAuditOperation(operation, position, result.member.userId),
          [result.member.userId],
        );
      }
      case "memberRemove": {
        const result = await this.kernel.runScript(
          MemberRemoveScript,
          operation.command,
          input.context,
        );
        const errors = prefixOperationErrors(result.userErrors, operation);
        if (!result.removedMemberId || errors.length > 0) {
          return failedOperation(operation, errors);
        }
        return appliedOperation(
          operation,
          result.removedMemberId,
          undefined,
          memberAuditOperation(operation, position, result.removedMemberId),
          [result.removedMemberId],
        );
      }
      case "memberRoleChange": {
        const beforeRole = await this.kernel.runScript(
          OrganizationMemberRoleReadScript,
          {
            organizationId: input.organizationId,
            userId: operation.command.userId,
            domain: operation.command.domain,
          },
          input.context,
        );
        const result = await this.kernel.runScript<
          MemberRoleChangeScriptParams,
          MemberRoleChangeResult
        >(
          MemberRoleChangeScript,
          { ...operation.command, actorId: input.context.userId },
          input.context,
        );
        const errors = prefixOperationErrors(result.userErrors, operation);
        if (!result.member || errors.length > 0) {
          return failedOperation(operation, errors);
        }
        if (beforeRole.role === result.member.role) {
          return noOp(operation, result.member);
        }
        return appliedOperation(
          operation,
          result.member.userId,
          result.member,
          memberAuditOperation(
            operation,
            position,
            result.member.userId,
            beforeRole.role ?? undefined,
          ),
          [result.member.userId],
        );
      }
      case "memberAccessRemove": {
        const result = await this.kernel.runScript(
          MemberAccessRemoveScript,
          operation.command,
          input.context,
        );
        const errors = prefixOperationErrors(result.userErrors, operation);
        if (!result.success || errors.length > 0) {
          return failedOperation(operation, errors);
        }
        return appliedOperation(
          operation,
          operation.command.userId,
          undefined,
          memberAuditOperation(operation, position, operation.command.userId),
          [operation.command.userId],
        );
      }
    }
    return assertNever(operation);
  }

  protected initialChanges(): OrganizationUpdateChanges {
    return { operations: [], affectedUserIds: [] };
  }

  protected mergeChanges(
    target: OrganizationUpdateChanges,
    source: OrganizationUpdateChanges | null,
  ): OrganizationUpdateChanges {
    return {
      operations: [...target.operations, ...(source?.operations ?? [])],
      affectedUserIds: [...target.affectedUserIds, ...(source?.affectedUserIds ?? [])],
    };
  }

  protected hasActualChanges(changes: OrganizationUpdateChanges): boolean {
    return changes.operations.length > 0;
  }

  protected prevalidationFailure(
    input: OrganizationAggregateUpdateWorkflowInput,
    validation: AggregatePrevalidation,
  ): OrganizationAggregateUpdateWorkflowResult {
    const errors = validation.userErrors as UserError[];
    const hasOperationErrors = Object.keys(validation.errorsByOperationIndex).length > 0;
    const operationResults: OrganizationUpdateOperationResult[] = input.operations.map(
      (operation, index) => ({
        type: operation.type,
        applied: false,
        errors:
          (validation.errorsByOperationIndex[index] as UserError[] | undefined) ??
          (hasOperationErrors
            ? [
                {
                  code: "BATCH_VALIDATION_FAILED",
                  message: "Operation was not executed because aggregate authorization failed",
                  field: [...operation.fieldPath],
                },
              ]
            : errors),
      }),
    );
    return {
      organization: null,
      operationResults,
      userErrors:
        operationResults.length > 0 ? operationResults.flatMap((result) => result.errors) : errors,
    };
  }

  protected async successResult(
    input: OrganizationAggregateUpdateWorkflowInput,
    operationResults: readonly OrganizationUpdateOperationResult[],
    changes: OrganizationUpdateChanges,
    workflowContext?: WorkflowExecutionContext,
  ): Promise<OrganizationAggregateUpdateWorkflowResult> {
    if (this.hasActualChanges(changes)) {
      await this.emitUpdated(input, changes, workflowContext);
    }
    return {
      organization: operationResults.some((result) => result.errors.length === 0)
        ? { id: input.organizationId }
        : null,
      operationResults,
      userErrors: operationResults.flatMap((result) => result.errors),
    };
  }

  @ChildWorkflowStep()
  private async emitUpdated(
    input: OrganizationAggregateUpdateWorkflowInput,
    changes: OrganizationUpdateChanges,
    workflowContext?: WorkflowExecutionContext,
  ): Promise<void> {
    await emitEvent(
      this.broker,
      {
        eventType: "organizationUpdated",
        payload: {
          projectId: input.organizationId,
          organizationId: input.organizationId,
          audit: aggregateMutationAudit("organizationUpdated", {
            projectId: input.organizationId,
            action: "UPDATE",
            command: "organizationUpdate",
            aggregate: { type: GlobalIdEntity.Organization, id: input.organizationId },
            operations: changes.operations,
          }),
        },
        context: { organizationId: input.organizationId, userId: input.context.userId },
        subject: { type: GlobalIdEntity.Organization, id: input.organizationId },
        actor: { type: "user", id: input.context.userId },
        emitKey: `organization:${input.organizationId}`,
      },
      {
        source: "workflow",
        workflowId: DBOS.workflowID!,
        stepId: "emitOrganizationUpdated",
        callId: input.organizationId,
        organizationId: input.organizationId,
      },
      { workflowContext: eventWorkflowContext(input.organizationId, workflowContext) },
    );
  }

  @SideEffectStep({ retry: MEDIA_RETRY, compensateOnFailure: true })
  private async linkLogoBackRef(
    organizationId: string,
    fileId: string,
  ): Promise<Media.FileLinkResult> {
    const result = await this.broker.call<Media.FileLinkResult, Media.FileLinkParams>(
      "media.fileLink",
      {
        fileId,
        entityRef: {
          service: "iam",
          entityType: "organization",
          entityId: organizationId,
        },
        owner: { type: "organization", id: organizationId },
        role: "logo",
      },
    );
    if (result.code === "LINK_FAILED") {
      throw new RetryableError("Unable to attach organization logo media file");
    }
    return result;
  }

  private compensateLinkLogoBackRef(organizationId: string, fileId: string): Promise<void> {
    return this.unlinkLogoMediaReference(organizationId, fileId);
  }

  @SideEffectStep({ retry: MEDIA_RETRY })
  private cleanupLogoBackRef(organizationId: string, fileId: string): Promise<void> {
    return this.unlinkLogoMediaReference(organizationId, fileId);
  }

  @SideEffectStep({ retry: MEDIA_RETRY })
  private unlinkLogoBackRef(organizationId: string, fileId: string): Promise<void> {
    return this.unlinkLogoMediaReference(organizationId, fileId);
  }

  private async unlinkLogoMediaReference(organizationId: string, fileId: string): Promise<void> {
    const result = await this.broker.call<Media.FileUnlinkResult, Media.FileUnlinkParams>(
      "media.fileUnlink",
      {
        fileId,
        entityRef: {
          service: "iam",
          entityType: "organization",
          entityId: organizationId,
        },
        role: "logo",
      },
    );
    if (!result.success) {
      throw new RetryableError("Unable to detach organization logo media file");
    }
  }
}

function operationAuthorization(
  operation: OrganizationUpdateOperation,
  userId: string,
): AuthorizationRequest {
  if (operation.type === "fields") {
    return { userId, domain: "org", resource: "org.profile", action: "write" };
  }
  if (operation.type === "memberInvite" || operation.type === "memberRoleChange") {
    return { userId, domain: "org", resource: "org.members", action: "write" };
  }
  return { userId, domain: "org", resource: "org.members", action: "admin" };
}

function appliedOperation(
  operation: OrganizationUpdateOperation,
  entityId: string,
  member: unknown,
  auditOperation: OrganizationAuditOperation,
  affectedUserIds: readonly string[],
): OrganizationUpdateStepResult {
  return {
    result: { type: operation.type, applied: true, entityId, member, errors: [] },
    changes: { operations: [auditOperation], affectedUserIds },
  };
}

function failedOperation(
  operation: OrganizationUpdateOperation,
  errors: readonly UserError[],
): OrganizationUpdateStepResult {
  return {
    result: { type: operation.type, applied: false, errors },
    changes: null,
  };
}

function noOp(
  operation: OrganizationUpdateOperation,
  member?: unknown,
): OrganizationUpdateStepResult {
  return {
    result: { type: operation.type, applied: false, member, errors: [] },
    changes: null,
  };
}

function prefixOperationErrors(
  errors: readonly UserError[],
  operation: OrganizationUpdateOperation,
): readonly UserError[] {
  return errors.map((error) => ({
    ...error,
    field:
      error.field === null
        ? null
        : error.field[0] === "organizationId"
          ? ["organizationId"]
          : [...operation.fieldPath, ...error.field],
  }));
}

function fieldsWouldChange(
  operation: Extract<OrganizationUpdateOperation, { readonly type: "fields" }>,
  before: OrganizationUpdateReadResult,
): boolean {
  return (
    (operation.command.name !== undefined && operation.command.name.trim() !== before.name) ||
    (operation.command.displayName !== undefined &&
      operation.command.displayName.trim() !== before.displayName) ||
    (operation.command.nextLogoId !== undefined && operation.command.nextLogoId !== before.logoId)
  );
}

function fieldsAuditOperation(
  operation: Extract<OrganizationUpdateOperation, { readonly type: "fields" }>,
  position: number,
  before: OrganizationUpdateReadResult,
  result: OrganizationUpdateResult,
): OrganizationAuditOperation {
  const organization = result.organization!;
  const changes: OrganizationAuditChange[] = [];
  if (before.name !== organization.name) {
    changes.push({
      path: "name",
      kind: "SET",
      before: visible(before.name),
      after: visible(organization.name),
    });
  }
  if (before.displayName !== organization.displayName) {
    changes.push({
      path: "displayName",
      kind: "SET",
      before: visible(before.displayName),
      after: visible(organization.displayName),
    });
  }
  if (before.logoId !== organization.logoId) {
    changes.push({ path: "logoId", kind: "SET", before: omitted(), after: omitted() });
  }
  return {
    position,
    type: operation.type,
    action: "UPDATE",
    target: { type: GlobalIdEntity.Organization, id: operation.command.organizationId },
    changes,
  };
}

function ownershipAuditOperation(
  operation: Extract<OrganizationUpdateOperation, { readonly type: "ownership" }>,
  position: number,
): OrganizationAuditOperation {
  return {
    position,
    type: operation.type,
    action: "UPDATE",
    target: { type: GlobalIdEntity.User, id: operation.command.newOwnerId },
    changes: [{ path: "ownerId", kind: "SET", before: omitted(), after: omitted() }],
  };
}

function memberAuditOperation(
  operation: Exclude<OrganizationUpdateOperation, { readonly type: "fields" | "ownership" }>,
  position: number,
  userId: string,
  beforeRole?: string,
): OrganizationAuditOperation {
  switch (operation.type) {
    case "memberInvite":
      return {
        position,
        type: operation.type,
        action: "CREATE",
        target: { type: GlobalIdEntity.Member, id: userId },
        changes: [{ path: "members", kind: "ADD", after: omitted() }],
      };
    case "memberRemove":
      return {
        position,
        type: operation.type,
        action: "DELETE",
        target: { type: GlobalIdEntity.Member, id: userId },
        changes: [{ path: "members", kind: "REMOVE", before: omitted() }],
      };
    case "memberRoleChange":
      return {
        position,
        type: operation.type,
        action: "UPDATE",
        target: { type: GlobalIdEntity.Member, id: userId },
        changes: [
          {
            path: `members.role.${operation.command.domain}`,
            kind: "SET",
            ...(beforeRole === undefined ? {} : { before: visible(beforeRole) }),
            after: visible(operation.command.role),
          },
        ],
      };
    case "memberAccessRemove":
      return {
        position,
        type: operation.type,
        action: "UNLINK",
        target: { type: GlobalIdEntity.Member, id: userId },
        changes: [
          {
            path: "members.access",
            kind: "REMOVE",
            before: visible(operation.command.domain),
          },
        ],
      };
  }
  return assertNever(operation);
}

function visible(value: unknown) {
  return { state: "VISIBLE" as const, value };
}

function omitted() {
  return { state: "OMITTED" as const };
}

function assertNever(value: never): never {
  throw new Error(`Unsupported organization update operation: ${JSON.stringify(value)}`);
}

function mediaLinkError(result: Media.FileLinkResult, fieldPath: readonly string[]): UserError {
  switch (result.code) {
    case "FILE_NOT_FOUND":
      return {
        code: "MEDIA_FILE_NOT_FOUND",
        message: "Media file not found",
        field: [...fieldPath, "logoId"],
      };
    case "FILE_INACTIVE":
      return {
        code: "MEDIA_FILE_INACTIVE",
        message: "Media file is not active",
        field: [...fieldPath, "logoId"],
      };
    case "OWNER_MISMATCH":
      return {
        code: "MEDIA_FILE_FORBIDDEN",
        message: "Media file does not belong to this owner",
        field: [...fieldPath, "logoId"],
      };
    case "LINK_FAILED":
    case "LINKED":
      return {
        code: "MEDIA_LINK_FAILED",
        message: "Unable to attach media file",
        field: [...fieldPath, "logoId"],
      };
  }
}
