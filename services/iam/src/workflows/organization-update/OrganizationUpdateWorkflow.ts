import { emitIamEvent } from "../../services/emitIamEvent.js";
import { z } from "zod";
import { organizationUpdateOutcome } from "../../authorization/organizationUpdateOutcome.js";
import type { OrganizationUpdateKey } from "../../repositories/organization/OrganizationUpdateResultRepository.js";
import { Inject, Injectable } from "@nestjs/common";
import type { Media } from "@zaytra/broker-contracts";
import { GlobalIdEntity } from "@zaytra/graphql-global-id";
import { aggregateMutationAudit } from "@zaytra/event-contracts";
import {
  eventWorkflowContext,
  AggregateUpdateWorkflow,
  ChildWorkflowStep,
  toOperationError,
  retryDurableOperation,
  InjectBroker,
  ServiceBroker,
  Workflow,
  WorkflowStep,
  type WorkflowExecutionContext,
  type AggregateOperationPlanItem,
  type AggregateOperationRef,
  type AggregatePrevalidation,
  type UserError,
  emitEvent,
} from "@zaytra/service-runtime";
import { Kernel } from "../../kernel/Kernel.js";
import { supportedOperation } from "./validateOperation.js";
import { type PreparedLogo } from "../../services/organizationCommand.js";
import { TransactionalStep } from "../IamTransactionalStep.js";
import type {
  OrganizationAggregateUpdateWorkflowInput,
  OrganizationAggregateUpdateWorkflowResult,
  OrganizationAuditOperation,
  OrganizationUpdateChanges,
  OrganizationUpdateOperation,
  OrganizationUpdateOperationResult,
  OrganizationUpdateReadResult,
} from "./dto/index.js";
import { OrganizationUpdateReadScript } from "./scripts/index.js";
import { LogoAttachments } from "./LogoAttachments.js";

import type { Command, Settlement, Stored, Rejection } from "./organizationUpdateTypes.js";
import { publication, matching, restore } from "./organizationUpdateOutcome.js";
import {
  invalidResult,
  prefixOperationErrors,
  mediaLinkError,
  rejection,
} from "./organizationUpdateErrors.js";
import { roleEvent } from "./organizationUpdateAudit.js";
import { OrganizationUpdateScenario } from "./scripts/OrganizationUpdateScenario.js";
import {
  OrganizationUpdateRecovery,
  mergeOrganizationChanges,
  organizationSuccess,
} from "./OrganizationUpdateRecovery.js";
@Injectable()
export class OrganizationUpdateWorkflow extends AggregateUpdateWorkflow<
  Command,
  OrganizationUpdateOperation,
  OrganizationUpdateOperationResult,
  OrganizationUpdateChanges,
  OrganizationAggregateUpdateWorkflowResult
> {
  private get scenario() {
    return new OrganizationUpdateScenario(this.kernel);
  }
  private readonly recovery: OrganizationUpdateRecovery;
  private readonly attachments: LogoAttachments;

  constructor(
    @InjectBroker("iam") broker: ServiceBroker,
    @Inject(Kernel) private readonly kernel: Kernel,
  ) {
    super(broker);
    this.attachments = new LogoAttachments(broker);
    this.recovery = new OrganizationUpdateRecovery(
      {
        resolveAttempt: (key) => this.resolveAttempt(key),
        resolveOrCancel: (key) => this.resolveOrCancel(key),
        markReleased: (key, attachmentId) => this.markReleased(key, attachmentId),
        acknowledge: (key, effect, id) => this.acknowledge(key, effect, id),
        complete: (key) => this.complete(key),
        emitRole: (input, operation, context) => this.emitRole(input, operation, context),
        emitOwnerChanged: (input, from, to, at) => this.emitOwnerChanged(input, from, to, at),
        emitUpdated: (input, changes, context) => this.emitUpdated(input, changes, context),
      },
      this.attachments,
    );
  }

  get transactionKernel(): Kernel {
    return this.kernel;
  }

  @Workflow("organizationUpdate")
  run(
    input:
      | OrganizationAggregateUpdateWorkflowInput
      | {
          recovery: OrganizationUpdateKey;
          organizationId: string;
          publicationContext: WorkflowExecutionContext;
        },
    workflowContext?: WorkflowExecutionContext,
  ): Promise<OrganizationAggregateUpdateWorkflowResult> {
    if ("recovery" in input) {
      if (
        workflowContext?.authorization ||
        workflowContext?.callerService !== "iam" ||
        workflowContext.scope.kind !== "organization" ||
        workflowContext.scope.organizationId !== input.organizationId ||
        workflowContext.scope.projectId !== undefined ||
        input.recovery.organizationId !== input.organizationId ||
        input.publicationContext?.scope.kind !== "organization" ||
        input.publicationContext.scope.instanceId !== workflowContext.scope.instanceId ||
        input.publicationContext.scope.organizationId !== input.organizationId ||
        input.publicationContext.authorization?.kind !== "tenant" ||
        input.publicationContext.authorization.subject !== input.recovery.actorId
      ) {
        throw new Error("Unverified recovery scope");
      }
      // The registry matched this binding against the original receipt. Only the
      // outstanding publications inherit it. No user command runs during recovery.
      return this.recovery.recover(input.recovery, input.publicationContext);
    }
    if (
      workflowContext?.scope.kind !== "organization" ||
      workflowContext.scope.organizationId !== input.organizationId ||
      workflowContext.scope.projectId !== undefined
    ) {
      throw new Error("Workflow authorization context is required");
    }
    return this.kernel.runWithWorkflowContext(
      input.context,
      async () => {
        // Unknown wire variants cannot be represented in a durable result.
        if (
          !Array.isArray(input.operations) ||
          input.operations.some((op) => !supportedOperation(op) || !op.command)
        ) {
          return {
            organization: null,
            operationResults: [],
            userErrors: [
              {
                code: "INVALID_INPUT",
                message: "Unsupported organization operation",
                field: ["operations"],
              },
            ],
          };
        }
        const { authorization: auth, commandId, requestHash } = workflowContext;
        if (
          !auth ||
          auth.kind !== "tenant" ||
          auth.projectId !== undefined ||
          !auth.subject.trim() ||
          auth.subject !== input.context.userId ||
          auth.organizationId !== input.organizationId ||
          input.context.organizationId !== input.organizationId ||
          !input.operations.length ||
          input.operations.some((op) => op.command.organizationId !== input.organizationId)
        ) {
          const validation = await this.prevalidateAggregate(input);
          return invalidResult(input, validation);
        }
        if (!commandId || !requestHash) {
          throw new Error("Missing registry identity");
        }
        const command = {
          ...input,
          key: {
            organizationId: input.organizationId,
            actorId: auth.subject,
            commandId,
            inputHash: requestHash,
          },
        };
        const saved = await this.lookup(command.key);
        if (saved) {
          return this.recovery.finishStored(command, matching(command, saved), workflowContext);
        }
        return this.executeAggregateUpdate(command, workflowContext);
      },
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
    return this.scenario.plan(input);
  }

  protected planOperations(
    operations: readonly AggregateOperationRef<OrganizationUpdateOperation>[],
  ): readonly AggregateOperationPlanItem[] {
    return operations.length ? [{ positions: operations.map(({ position }) => position) }] : [];
  }

  @WorkflowStep()
  private lookup(key: OrganizationUpdateKey) {
    return this.scenario.lookup(key);
  }

  protected async applyPlanItem(input: Command, item: AggregateOperationPlanItem) {
    if (item.positions.length !== input.operations.length) {
      throw new Error("Incomplete organization update group");
    }
    const saved = await this.applyGroup(input);
    return new Map(restore(saved.outcome).map((step, p) => [p, step]));
  }

  private async applyGroup(input: Command): Promise<Stored> {
    const first = input.operations[0]!;
    const logo = first.type === "fields" ? first.command.logoId : undefined;
    let prepared: PreparedLogo | undefined;
    const reject = (errors: readonly UserError[]) =>
      this.rejectGroup(input, rejection(input, 0, errors));
    if (logo !== undefined) {
      const before = await this.readOrganization(input, input.organizationId);
      if (before.error) {
        return reject(prefixOperationErrors([before.error], first));
      }
      if (!before.found) {
        return reject([
          { code: "NOT_FOUND", message: "Organization not found", field: ["organizationId"] },
        ]);
      }
      prepared = { previous: before.logoId };
    }
    for (let attempt = 0; ; attempt++) {
      if (
        logo &&
        prepared &&
        !prepared.attachmentId &&
        (logo !== prepared.previous || attempt > 0)
      ) {
        const attachmentId = input.key.commandId + ":0:logo";
        const raced = await retryDurableOperation(() =>
          this.reserveLogo(
            input.key,
            logo,
            attachmentId,
            input.operations.map((op) => op.type),
          ),
        );
        if (raced) {
          return matching(input, raced);
        }
        let link: Media.LogoAttachmentResult;
        try {
          link = await this.attachments.prepare({
            organizationId: input.organizationId,
            fileId: logo,
            operation: "prepare",
            attachmentId,
          });
        } catch (error) {
          return this.recovery.failedAttempt(input, error);
        }
        if (link.code !== "LINKED") {
          const saved = await this.lookup(input.key);
          if (saved) {
            return matching(input, saved);
          }
          return reject([mediaLinkError(link.code, first.fieldPath)]);
        }
        prepared = { ...prepared, attachmentId };
      }
      try {
        return matching(
          input,
          await retryDurableOperation(() => this.applyOperations(input, prepared, attempt >= 2)),
        );
      } catch (error) {
        const failure = toOperationError(error);
        if (failure.code === "IAM_LOCK_PLAN_CHANGED" && attempt < 2) {
          continue;
        }
        if (!failure.retryable && failure.code === "IAM_WRITE_REJECTED") {
          const details = z
            .strictObject({
              position: z.number().int().nonnegative(),
              field: z.enum(["name", "email", "role", "roles"]),
              applied: z.array(z.number().int().nonnegative()),
            })
            .parse(failure.details);
          const op = input.operations[details.position];
          if (!op || details.applied.some((p) => p >= details.position)) {
            throw error;
          }
          return this.rejectGroup(
            input,
            rejection(
              input,
              details.position,
              [
                {
                  code: "CONFLICT",
                  message: failure.message,
                  field: [...op.fieldPath, details.field],
                },
              ],
              details.applied,
            ),
          );
        }
        if (failure.retryable || failure.code !== "IAM_GROUP_REJECTED") {
          return this.recovery.failedAttempt(input, error);
        }
        const outcome = organizationUpdateOutcome.parse(failure.details);
        if (outcome.kind !== "rejected") {
          throw error;
        }
        return this.rejectGroup(input, outcome);
      }
    }
  }

  @TransactionalStep()
  private reserveLogo(
    key: OrganizationUpdateKey,
    fileId: string,
    attachmentId: string,
    types: OrganizationUpdateOperation["type"][],
  ) {
    return this.scenario.reserveLogo(key, fileId, attachmentId, types);
  }
  @TransactionalStep()
  private resolveAttempt(key: OrganizationUpdateKey) {
    return this.scenario.resolveAttempt(key);
  }

  @TransactionalStep()
  private resolveOrCancel(key: OrganizationUpdateKey) {
    return this.scenario.resolveOrCancel(key);
  }
  @TransactionalStep()
  private markReleased(key: OrganizationUpdateKey, attachmentId: string) {
    return this.scenario.markReleased(key, attachmentId);
  }

  @WorkflowStep()
  private readOrganization(
    input: Command,
    organizationId: string,
  ): Promise<OrganizationUpdateReadResult> {
    return this.kernel.runScript(OrganizationUpdateReadScript, { organizationId }, input.context);
  }

  @TransactionalStep()
  private async applyOperations(
    input: Command,
    prepared: PreparedLogo | undefined,
    exclusive: boolean,
  ) {
    return this.scenario.apply(input, prepared, exclusive);
  }

  private rejectGroup(input: Command, outcome: Rejection) {
    return retryDurableOperation(() => this.recordRejection(input, outcome));
  }
  @TransactionalStep()
  private async recordRejection(input: Command, outcome: Rejection) {
    return this.scenario.recordRejection(input, outcome);
  }

  @TransactionalStep()
  private acknowledge(key: OrganizationUpdateKey, effect: "event" | "media", id: string) {
    return this.scenario.acknowledge(key, effect, id);
  }

  @TransactionalStep()
  private async complete(key: OrganizationUpdateKey) {
    return this.scenario.complete(key);
  }

  protected initialChanges(): OrganizationUpdateChanges {
    return { operations: [], affectedUserIds: [] };
  }

  protected mergeChanges(
    target: OrganizationUpdateChanges,
    source: OrganizationUpdateChanges | null,
  ): OrganizationUpdateChanges {
    return mergeOrganizationChanges(target, source);
  }

  protected hasActualChanges(changes: OrganizationUpdateChanges): boolean {
    return changes.operations.length > 0;
  }

  protected async prevalidationFailure(
    input: Command,
    validation: AggregatePrevalidation,
    context?: WorkflowExecutionContext,
  ) {
    const failed = Number(Object.keys(validation.errorsByOperationIndex)[0] ?? 0);
    const saved = await this.rejectGroup(
      input,
      rejection(input, failed, validation.userErrors as UserError[]),
    );
    return this.recovery.finishStored(input, saved, context);
  }

  protected async finishPlan(
    input: Command,
    results: readonly OrganizationUpdateOperationResult[],
    _changes: OrganizationUpdateChanges,
    context?: WorkflowExecutionContext,
  ) {
    const row = await this.lookup(input.key);
    if (!row) {
      throw new Error("Missing organization result");
    }
    const saved = matching(input, row);
    const committed = saved.outcome.kind === "committed";
    if (
      results.some(
        (result, p) =>
          result.type !== input.operations[p]?.type ||
          committed !== !result.errors.length ||
          result.applied !== saved.outcome.operations[p]?.applied,
      )
    ) {
      throw new Error("Mixed organization outcome");
    }
    return this.recovery.finishStored(input, saved, context);
  }

  protected async successResult(
    input: Settlement,
    operationResults: readonly OrganizationUpdateOperationResult[],
  ): Promise<OrganizationAggregateUpdateWorkflowResult> {
    return organizationSuccess(input, operationResults);
  }

  @ChildWorkflowStep()
  private async emitRole(
    input: Settlement,
    operation: OrganizationAuditOperation,
    context?: WorkflowExecutionContext,
  ) {
    const { organizationId, key } = input;
    const { position, target, type } = operation;
    const roleId = target.id;
    const { eventType } = roleEvent(type);
    const subject = { type: GlobalIdEntity.Role, id: roleId } as const;
    await emitIamEvent(
      this.broker,
      {
        eventType,
        payload: {
          roleId,
          organizationId,
        },
        subject,
        actor: { type: "user", id: key.actorId },
        context: { organizationId, userId: key.actorId },
        emitKey: "role:" + roleId,
      },
      {
        source: "workflow",
        workflowId: key.commandId,
        stepId: "emitRole:" + position,
        callId: roleId,
        organizationId,
      },
      { workflowContext: eventWorkflowContext(organizationId, context) },
    );
  }

  @ChildWorkflowStep()
  private async emitOwnerChanged(
    { key }: Settlement,
    previousOwnerUserId: string,
    newOwnerUserId: string,
    changedAt: string,
  ) {
    const instanceId = this.kernel.workflow.instanceId;
    await emitIamEvent(
      this.broker,
      {
        eventType: "organization.ownerChanged",
        emitKey: key.commandId,
        context: { instanceId },
        subject: { type: "Organization", id: key.organizationId },
        actor: { type: "user", id: key.actorId },
        payload: {
          organizationId: key.organizationId,
          previousOwnerUserId,
          newOwnerUserId,
          changedAt,
        },
      },
      { source: "workflow", workflowId: key.commandId, stepId: "ownerChanged" },
      { workflowContext: { callerService: "iam", scope: { kind: "instance", instanceId } } },
    );
  }

  @ChildWorkflowStep()
  private async emitUpdated(
    input: Settlement,
    changes: OrganizationUpdateChanges,
    workflowContext?: WorkflowExecutionContext,
  ): Promise<void> {
    const event = publication(input.key);
    const reply = await emitEvent(
      this.broker,
      {
        eventType: "organizationUpdated",
        audit: aggregateMutationAudit("organizationUpdated", {
          scope: "ORGANIZATION",
          projectId: null,
          applications: changes.applications,
          action: "UPDATE",
          command: "organizationUpdate",
          aggregate: { type: GlobalIdEntity.Organization, id: input.organizationId },
          operations: changes.operations,
        }),
        payload: {
          organizationId: input.organizationId,
          affectedUserIds: [...new Set(changes.affectedUserIds)],
        },
        context: { organizationId: input.organizationId, userId: input.key.actorId },
        subject: { type: GlobalIdEntity.Organization, id: input.organizationId },
        actor: { type: "user", id: input.key.actorId },
        emitKey: `organization:${input.organizationId}`,
      },
      event.request,
      { workflowContext: eventWorkflowContext(input.organizationId, workflowContext) },
    );
    if (reply.eventId !== event.eventId || reply.eventType !== "organizationUpdated") {
      throw new Error("Unexpected organization event acknowledgement");
    }
  }
}
