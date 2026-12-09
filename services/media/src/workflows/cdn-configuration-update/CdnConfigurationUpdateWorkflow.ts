import { GlobalIdEntity } from "@zaytra/graphql-global-id";
import { aggregateMutationAudit } from "@zaytra/event-contracts";
import { Inject, Injectable } from "@nestjs/common";
import {
  eventWorkflowContext,
  type WorkflowExecutionContext,
  AggregateUpdateWorkflow,
  ChildWorkflowStep,
  DBOS,
  InjectBroker,
  Policy,
  ServiceBroker,
  Workflow,
  WorkflowStep,
  type AggregateOperationPlanItem,
  type AggregateOperationRef,
  type AggregatePrevalidation,
  type DurableStepResult,
} from "@zaytra/service-runtime";
import { emitPlatformEvent } from "@zaytra/service-runtime/platform";
import { Kernel } from "../../kernel/Kernel.js";
import type { RunScriptContext } from "../../kernel/types.js";
import type { CdnConfigurationUpdateInput } from "../../repositories/CdnConfigurationRepository.js";
import type {
  CdnRoutingRuleInput,
  CdnRoutingRuleUpdateInput,
} from "../../repositories/CdnRoutingRuleRepository.js";
import { TransactionalStep } from "../MediaTransactionalStep.js";
import {
  CdnConfigurationFieldsScript,
  CdnConfigurationReadScript,
  CdnConfigurationSetDefaultScript,
  CdnRoutingRuleCreateScript,
  CdnRoutingRuleDeleteScript,
  CdnRoutingRuleUpdateScript,
} from "./scripts/index.js";
import type {
  CdnConfigurationChanges,
  CdnConfigurationOperationResult,
  CdnConfigurationUpdateOperation,
  CdnConfigurationUpdateWorkflowInput,
  CdnConfigurationUpdateWorkflowResult,
} from "./dto/index.js";

type StepResult = DurableStepResult<CdnConfigurationOperationResult, CdnConfigurationChanges>;
interface CdnConfigurationPrevalidation extends AggregatePrevalidation {
  readonly configurationFound: boolean;
}

@Injectable()
export class CdnConfigurationUpdateWorkflow extends AggregateUpdateWorkflow<
  CdnConfigurationUpdateWorkflowInput,
  CdnConfigurationUpdateOperation,
  CdnConfigurationOperationResult,
  CdnConfigurationChanges,
  CdnConfigurationUpdateWorkflowResult
> {
  constructor(
    @InjectBroker("media") broker: ServiceBroker,
    @Inject(Kernel) private readonly kernel: Kernel,
  ) {
    super(broker);
  }

  get transactionKernel(): Kernel {
    return this.kernel;
  }

  @Workflow("cdnConfigurationUpdate")
  @Policy<CdnConfigurationUpdateWorkflowInput>({
    resource: "project.data",
    action: "write",
    organizationId: (_self, input) => input.context.organizationId,
    domain: (_self, input) => `project:${input.context.projectId}`,
  })
  run(
    input: CdnConfigurationUpdateWorkflowInput,
    workflowContext?: WorkflowExecutionContext,
  ): Promise<CdnConfigurationUpdateWorkflowResult> {
    return this.kernel.runWithWorkflowContext({ ...input.context }, () =>
      this.executeAggregateUpdate(input, workflowContext),
    );
  }

  protected operations(input: CdnConfigurationUpdateWorkflowInput) {
    return input.operations;
  }

  protected prevalidateAggregate(
    input: CdnConfigurationUpdateWorkflowInput,
  ): Promise<CdnConfigurationPrevalidation> {
    return this.prevalidate(input, { ...input.context });
  }

  @WorkflowStep()
  private async prevalidate(
    input: CdnConfigurationUpdateWorkflowInput,
    context: RunScriptContext,
  ): Promise<CdnConfigurationPrevalidation> {
    const result = await this.kernel.runScript(
      CdnConfigurationReadScript,
      {
        id: input.cdnConfigurationId,
        routingRuleIds: input.operations.flatMap((operation) =>
          operation.type === "routingRuleUpdate" || operation.type === "routingRuleDelete"
            ? [operation.routingRuleId!]
            : [],
        ),
      },
      context,
    );
    if (!result.exists) {
      return {
        valid: false,
        configurationFound: false,
        errorsByOperationIndex: {},
        userErrors: [
          {
            message: "CDN configuration not found",
            field: ["cdnConfigurationId"],
            code: "NOT_FOUND",
          },
        ],
      };
    }
    const errorsByOperationIndex: Record<number, readonly unknown[]> = {};
    const foreignIds = new Set(result.foreignRoutingRuleIds);
    for (const [index, operation] of input.operations.entries()) {
      if (operation.type !== "routingRuleUpdate" && operation.type !== "routingRuleDelete") {
        continue;
      }
      if (!operation.routingRuleId || !foreignIds.has(operation.routingRuleId)) {
        continue;
      }
      errorsByOperationIndex[index] = [
        {
          message: "CDN routing rule does not belong to this configuration",
          field: [...operation.meta.fieldPrefix, "routingRuleId"],
          code: "NOT_FOUND",
        },
      ];
    }
    const userErrors = Object.values(errorsByOperationIndex).flat();
    return {
      valid: userErrors.length === 0,
      configurationFound: true,
      errorsByOperationIndex,
      userErrors,
    };
  }

  protected planOperations(
    operations: readonly AggregateOperationRef<CdnConfigurationUpdateOperation>[],
  ): readonly AggregateOperationPlanItem[] {
    return operations.map(({ position }) => ({ positions: [position] }));
  }

  protected async applyPlanItem(
    input: CdnConfigurationUpdateWorkflowInput,
    item: AggregateOperationPlanItem,
  ): Promise<ReadonlyMap<number, StepResult>> {
    if (item.positions.length !== 1) {
      throw new Error("CDN configuration operations are applied independently");
    }
    const position = item.positions[0]!;
    const operation = input.operations[position]!;
    const result = await this.applyOperation(input, operation, position, { ...input.context });
    return new Map([[position, result]]);
  }

  private applyOperation(
    input: CdnConfigurationUpdateWorkflowInput,
    operation: CdnConfigurationUpdateOperation,
    position: number,
    context: RunScriptContext,
  ): Promise<StepResult> {
    switch (operation.type) {
      case "fields":
        return this.updateFields(input.cdnConfigurationId, operation, position, context);
      case "lifecycle":
        return this.setDefault(input.cdnConfigurationId, operation, position, context);
      case "routingRuleCreate":
      case "routingRuleUpdate":
      case "routingRuleDelete":
        return this.updateRoutingRule(input.cdnConfigurationId, operation, position, context);
      default:
        return assertNever(operation);
    }
  }

  @TransactionalStep()
  private async updateFields(
    id: string,
    operation: Extract<CdnConfigurationUpdateOperation, { type: "fields" }>,
    position: number,
    context: RunScriptContext,
  ): Promise<StepResult> {
    const result = await this.kernel.runScript(
      CdnConfigurationFieldsScript,
      { id, changes: operation.params as CdnConfigurationUpdateInput },
      context,
    );
    return operationStep("fields", prefixErrors(result.userErrors, operation.meta.fieldPrefix), {
      position,
      type: operation.type,
      action: "UPDATE",
      changes: Object.keys(operation.params).map((field) => ({
        path: `fields.${field}`,
        kind: "SET" as const,
      })),
    });
  }

  @TransactionalStep()
  private async setDefault(
    id: string,
    operation: Extract<CdnConfigurationUpdateOperation, { type: "lifecycle" }>,
    position: number,
    context: RunScriptContext,
  ): Promise<StepResult> {
    const result = await this.kernel.runScript(CdnConfigurationSetDefaultScript, { id }, context);
    return operationStep("lifecycle", prefixErrors(result.userErrors, operation.meta.fieldPrefix), {
      position,
      type: operation.type,
      action: "UPDATE",
      changes: [{ path: "lifecycle.isDefault", kind: "SET" }],
    });
  }

  @TransactionalStep()
  private async updateRoutingRule(
    cdnConfigurationId: string,
    operation: Extract<
      CdnConfigurationUpdateOperation,
      { type: "routingRuleCreate" | "routingRuleUpdate" | "routingRuleDelete" }
    >,
    position: number,
    context: RunScriptContext,
  ): Promise<StepResult> {
    if (operation.type === "routingRuleCreate") {
      const result = await this.kernel.runScript(
        CdnRoutingRuleCreateScript,
        {
          cdnConfigurationId,
          params: operation.params as Omit<CdnRoutingRuleInput, "cdnConfigurationId">,
        },
        context,
      );
      const errors = prefixErrors(result.userErrors, operation.meta.fieldPrefix);
      return routingRuleStep(errors, result.routingRule, undefined, {
        position,
        type: operation.type,
        action: "CREATE",
        target: result.routingRule
          ? { type: "cdnRoutingRule", id: result.routingRule.id }
          : undefined,
        changes: [],
      });
    }
    if (operation.type === "routingRuleUpdate") {
      const result = await this.kernel.runScript(
        CdnRoutingRuleUpdateScript,
        {
          id: operation.routingRuleId!,
          changes: operation.params as CdnRoutingRuleUpdateInput,
        },
        context,
      );
      const errors = prefixErrors(result.userErrors, operation.meta.fieldPrefix);
      return routingRuleStep(errors, result.routingRule, undefined, {
        position,
        type: operation.type,
        action: "UPDATE",
        target: result.routingRule
          ? { type: "cdnRoutingRule", id: result.routingRule.id }
          : undefined,
        changes: Object.keys(operation.params).map((field) => ({
          path: `routingRules.${operation.routingRuleId}.${field}`,
          kind: "SET" as const,
        })),
      });
    }
    const result = await this.kernel.runScript(
      CdnRoutingRuleDeleteScript,
      { id: operation.routingRuleId! },
      context,
    );
    const errors = prefixErrors(result.userErrors, operation.meta.fieldPrefix);
    return routingRuleStep(errors, null, result.deletedRoutingRuleId ?? undefined, {
      position,
      type: operation.type,
      action: "DELETE",
      target: result.deletedRoutingRuleId
        ? { type: "cdnRoutingRule", id: result.deletedRoutingRuleId }
        : undefined,
      changes: [],
    });
  }

  protected mergeChanges(
    target: CdnConfigurationChanges,
    source: CdnConfigurationChanges | null,
  ): void {
    if (!source) {
      return;
    }
    target.changed ||= source.changed;
    target.changedOperationTypes = [
      ...target.changedOperationTypes,
      ...source.changedOperationTypes,
    ];
    target.auditOperations = [...target.auditOperations, ...source.auditOperations];
  }

  protected initialChanges(): CdnConfigurationChanges {
    return { changed: false, changedOperationTypes: [], auditOperations: [] };
  }

  protected hasActualChanges(changes: CdnConfigurationChanges): boolean {
    return changes.changed;
  }

  protected prevalidationFailure(
    input: CdnConfigurationUpdateWorkflowInput,
    validation: AggregatePrevalidation,
  ): CdnConfigurationUpdateWorkflowResult {
    const configurationFound = (validation as CdnConfigurationPrevalidation).configurationFound;
    const operationResults: readonly CdnConfigurationOperationResult[] = configurationFound
      ? input.operations.map((operation, index) => ({
          type:
            operation.type === "fields"
              ? "fields"
              : operation.type === "lifecycle"
                ? "lifecycle"
                : "routingRule",
          applied: false,
          errors: (validation.errorsByOperationIndex[index] as
            CdnConfigurationOperationResult["errors"] | undefined) ?? [
            {
              message: "CDN configuration update prevalidation failed",
              field: [...operation.meta.fieldPrefix],
              code: "PREVALIDATION_FAILED",
            },
          ],
        }))
      : [];
    return {
      configuration: configurationFound ? { id: input.cdnConfigurationId } : null,
      operationResults,
      userErrors: configurationFound
        ? operationResults.flatMap((result) => result.errors)
        : (validation.userErrors as CdnConfigurationUpdateWorkflowResult["userErrors"]),
    };
  }

  protected async successResult(
    input: CdnConfigurationUpdateWorkflowInput,
    results: readonly CdnConfigurationOperationResult[],
    changes: CdnConfigurationChanges,
    workflowContext?: WorkflowExecutionContext,
  ): Promise<CdnConfigurationUpdateWorkflowResult> {
    if (changes.changed) {
      await this.emitUpdated(input, changes, workflowContext);
    }
    return {
      configuration: { id: input.cdnConfigurationId },
      operationResults: results,
      userErrors: results.flatMap((result) => result.errors),
    };
  }

  @ChildWorkflowStep()
  private async emitUpdated(
    input: CdnConfigurationUpdateWorkflowInput,
    changes: CdnConfigurationChanges,
    workflowContext?: WorkflowExecutionContext,
  ): Promise<void> {
    await emitPlatformEvent(
      this.broker,
      {
        eventType: "cdnConfigurationUpdated",
        payload: {
          cdnConfigurationId: input.cdnConfigurationId,
          projectId: input.context.projectId,
          changedOperationTypes: changes.changedOperationTypes,
          audit: aggregateMutationAudit("cdnConfigurationUpdated", {
            projectId: input.context.projectId,
            action: "UPDATE",
            command: "cdnConfigurationUpdate",
            aggregate: { type: GlobalIdEntity.CdnConfiguration, id: input.cdnConfigurationId },
            operations: changes.auditOperations,
          }),
        },
        context: { organizationId: input.context.organizationId, userId: input.context.userId },
        subject: { type: GlobalIdEntity.CdnConfiguration, id: input.cdnConfigurationId },
        actor: input.context.userId ? { type: "user", id: input.context.userId } : undefined,
        emitKey: `cdnConfiguration:${input.cdnConfigurationId}`,
      },
      {
        source: "workflow",
        workflowId: DBOS.workflowID!,
        stepId: "emitCdnConfigurationUpdated",
        callId: input.cdnConfigurationId,
        organizationId: input.context.organizationId,
      },
      { workflowContext: eventWorkflowContext(input.context.organizationId, workflowContext) },
    );
  }
}

function operationStep(
  type: CdnConfigurationOperationResult["type"],
  errors: CdnConfigurationOperationResult["errors"],
  auditOperation: CdnConfigurationChanges["auditOperations"][number],
): StepResult {
  const applied = errors.length === 0;
  return {
    result: { type, applied, errors },
    changes: {
      changed: applied,
      changedOperationTypes: applied ? [type] : [],
      auditOperations: applied ? [auditOperation] : [],
    },
  };
}

function routingRuleStep(
  errors: CdnConfigurationOperationResult["errors"],
  routingRule: CdnConfigurationOperationResult["routingRule"],
  entityId = routingRule?.id,
  auditOperation?: CdnConfigurationChanges["auditOperations"][number],
): StepResult {
  const step = operationStep("routingRule", errors, auditOperation!);
  return { ...step, result: { ...step.result, entityId, routingRule } };
}

function prefixErrors(
  errors: readonly { message: string; field?: string[]; code?: string }[],
  prefix: readonly string[],
) {
  return errors.map((error) => ({ ...error, field: [...prefix, ...(error.field ?? [])] }));
}

function assertNever(value: never): never {
  throw new Error(`Unsupported CDN configuration operation: ${JSON.stringify(value)}`);
}
