import { GlobalIdEntity } from "@zaytra/graphql-global-id";
import { Inject, Injectable } from "@nestjs/common";
import { aggregateMutationAudit } from "@zaytra/event-contracts";
import {
  eventWorkflowContext,
  AggregateUpdateWorkflow,
  ChildWorkflowStep,
  DBOS,
  InjectBroker,
  Policy,
  ServiceBroker,
  Workflow,
  type AggregateOperationPlanItem,
  type AggregateOperationRef,
  type AggregatePrevalidation,
  type DurableStepResult,
  type UserError,
  type WorkflowExecutionContext,
} from "@zaytra/service-runtime";
import { emitPlatformEvent } from "@zaytra/service-runtime/platform";
import { Kernel } from "../../kernel/Kernel.js";
import { TransactionalStep } from "../IamTransactionalStep.js";
import type {
  RoleUpdateChanges,
  RoleUpdateOperation,
  RoleUpdateOperationResult,
  RoleUpdateWorkflowInput,
  RoleUpdateWorkflowResult,
} from "./dto/index.js";
import { RoleUpdateScript } from "./scripts/index.js";

type RoleUpdateStepResult = DurableStepResult<RoleUpdateOperationResult, RoleUpdateChanges>;

@Injectable()
export class RoleUpdateWorkflow extends AggregateUpdateWorkflow<
  RoleUpdateWorkflowInput,
  RoleUpdateOperation,
  RoleUpdateOperationResult,
  RoleUpdateChanges,
  RoleUpdateWorkflowResult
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

  @Workflow("roleUpdate")
  @Policy<RoleUpdateWorkflowInput>({
    resource: "org.roles",
    action: "write",
    organizationId: (_self, input) => input.organizationId,
  })
  run(
    input: RoleUpdateWorkflowInput,
    workflowContext?: WorkflowExecutionContext,
  ): Promise<RoleUpdateWorkflowResult> {
    return this.kernel.runWithWorkflowContext(
      input.context,
      () => this.executeAggregateUpdate(input, workflowContext),
      workflowContext,
    );
  }

  protected operations(input: RoleUpdateWorkflowInput) {
    return input.operations;
  }

  protected async prevalidateAggregate(
    input: RoleUpdateWorkflowInput,
  ): Promise<AggregatePrevalidation> {
    const userErrors: UserError[] =
      input.operations.length === 0
        ? [
            {
              code: "INVALID_INPUT",
              message: "At least one role operation is required",
              field: ["operations"],
            },
          ]
        : [];
    return { valid: userErrors.length === 0, errorsByOperationIndex: {}, userErrors };
  }

  protected planOperations(
    operations: readonly AggregateOperationRef<RoleUpdateOperation>[],
  ): readonly AggregateOperationPlanItem[] {
    return operations.length > 0 ? [{ positions: operations.map(({ position }) => position) }] : [];
  }

  protected async applyPlanItem(
    input: RoleUpdateWorkflowInput,
    item: AggregateOperationPlanItem,
  ): Promise<ReadonlyMap<number, RoleUpdateStepResult>> {
    const result = await this.applyOperations(input);
    return new Map(
      item.positions.map((position) => [
        position,
        {
          result: result.results[position]!,
          changes: {
            roleName: result.changes.roleName,
            roleDomain: result.changes.roleDomain,
            operations: result.changes.operations.filter(
              (operation) => operation.position === position,
            ),
          },
        },
      ]),
    );
  }

  @TransactionalStep()
  private applyOperations(input: RoleUpdateWorkflowInput) {
    return this.kernel.runScript(
      RoleUpdateScript,
      { organizationId: input.organizationId, roleId: input.roleId, operations: input.operations },
      input.context,
    );
  }

  protected initialChanges(): RoleUpdateChanges {
    return { operations: [] };
  }

  protected mergeChanges(
    target: RoleUpdateChanges,
    source: RoleUpdateChanges | null,
  ): RoleUpdateChanges {
    return {
      roleName: target.roleName ?? source?.roleName,
      roleDomain: target.roleDomain ?? source?.roleDomain,
      operations: [...target.operations, ...(source?.operations ?? [])],
    };
  }

  protected hasActualChanges(changes: RoleUpdateChanges): boolean {
    return changes.operations.length > 0;
  }

  protected prevalidationFailure(
    input: RoleUpdateWorkflowInput,
    validation: AggregatePrevalidation,
  ): RoleUpdateWorkflowResult {
    const errors = validation.userErrors as UserError[];
    return {
      role: null,
      operationResults: input.operations.map((operation) => ({
        type: operation.type,
        applied: false,
        errors,
      })),
      userErrors: errors,
    };
  }

  protected async successResult(
    input: RoleUpdateWorkflowInput,
    operationResults: readonly RoleUpdateOperationResult[],
    changes: RoleUpdateChanges,
    workflowContext?: WorkflowExecutionContext,
  ): Promise<RoleUpdateWorkflowResult> {
    if (this.hasActualChanges(changes)) {
      await this.emitUpdated(input, changes, workflowContext);
    }
    const firstSuccess = operationResults.some((result) => result.errors.length === 0);
    return {
      role:
        firstSuccess && changes.roleName && changes.roleDomain
          ? {
              organizationId: input.organizationId,
              domain: changes.roleDomain,
              name: changes.roleName,
            }
          : null,
      operationResults,
      userErrors: operationResults.flatMap((result) => result.errors),
    };
  }

  @ChildWorkflowStep()
  private async emitUpdated(
    input: RoleUpdateWorkflowInput,
    changes: RoleUpdateChanges,
    workflowContext?: WorkflowExecutionContext,
  ): Promise<void> {
    await emitPlatformEvent(
      this.broker,
      {
        eventType: "roleUpdated",
        payload: {
          projectId: input.organizationId,
          roleId: input.roleId,
          audit: aggregateMutationAudit("roleUpdated", {
            projectId: input.organizationId,
            action: "UPDATE",
            command: "roleUpdate",
            aggregate: { type: GlobalIdEntity.Role, id: input.roleId },
            operations: changes.operations.map((operation) => ({
              ...operation,
              target: { type: GlobalIdEntity.Role, id: input.roleId },
            })),
          }),
        },
        context: { organizationId: input.organizationId, userId: input.context.userId },
        subject: { type: GlobalIdEntity.Role, id: input.roleId },
        actor: { type: "user", id: input.context.userId },
        emitKey: `role:${input.roleId}`,
      },
      {
        source: "workflow",
        workflowId: DBOS.workflowID!,
        stepId: "emitRoleUpdated",
        callId: input.roleId,
        organizationId: input.organizationId,
      },
      { workflowContext: eventWorkflowContext(input.organizationId, workflowContext) },
    );
  }
}
