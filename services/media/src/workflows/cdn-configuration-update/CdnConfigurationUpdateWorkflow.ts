import { CommandEffects } from "../CommandEffects.js";
import { GlobalIdEntity } from "@zaytra/graphql-global-id";
import { aggregateMutationAudit } from "@zaytra/event-contracts";
import { Inject, Injectable } from "@nestjs/common";
import {
  eventWorkflowContext,
  type WorkflowExecutionContext,
  AggregateUpdateWorkflow,
  ChildWorkflowStep,
  InjectBroker,
  Policy,
  ServiceBroker,
  Workflow,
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

  @TransactionalStep()
  protected prevalidateAggregate(
    input: CdnConfigurationUpdateWorkflowInput,
    registry?: WorkflowExecutionContext,
  ): Promise<CdnConfigurationPrevalidation> {
    return this.kernel.repository.commandResults.once(
      registry,
      "cdnConfigurationUpdate:validation",
      () => this.prevalidate(input, { ...input.context }),
    );
  }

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
            ? (operation.routingRuleId ?? [])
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
    if (!input.operations.length) {
      return {
        valid: false,
        configurationFound: true,
        errorsByOperationIndex: {},
        userErrors: [
          {
            message: "At least one operation is required",
            field: ["operations"],
            code: "EMPTY_OPERATIONS",
          },
        ],
      };
    }
    const errorsByOperationIndex: Record<number, readonly unknown[]> = {};
    const foreignIds = new Set(result.foreignRoutingRuleIds);
    for (const [index, operation] of input.operations.entries()) {
      const error = operationError(operation, foreignIds);
      if (error) {
        errorsByOperationIndex[index] = prefixErrors([error], operation.meta.fieldPrefix);
      }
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
    registry?: WorkflowExecutionContext,
  ): Promise<ReadonlyMap<number, StepResult>> {
    if (item.positions.length !== 1) {
      throw new Error("CDN configuration operations are applied independently");
    }
    const position = item.positions[0]!;
    const result = await this.applyPosition(input, position, registry);
    return new Map([[position, result]]);
  }

  @TransactionalStep()
  private applyPosition(
    input: CdnConfigurationUpdateWorkflowInput,
    position: number,
    registry?: WorkflowExecutionContext,
  ): Promise<StepResult> {
    return this.kernel.repository.commandResults.once(
      registry,
      "cdnConfigurationUpdate:" + position,
      async () => {
        const step = await this.applyOperation(input, input.operations[position]!, position, {
          ...input.context,
        });
        if (step.changes?.auditOperations.length) {
          step.changes.applications = [
            await this.kernel.repository.commandResults.application(
              { type: GlobalIdEntity.CdnConfiguration, id: input.cdnConfigurationId },
              [position],
              "position:" + position,
            ),
          ];
        }
        return step;
      },
    );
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
          ? { type: GlobalIdEntity.CdnRoutingRule, id: result.routingRule.id }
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
          ? { type: GlobalIdEntity.CdnRoutingRule, id: result.routingRule.id }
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
        ? { type: GlobalIdEntity.CdnRoutingRule, id: result.deletedRoutingRuleId }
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
    (target.applications ??= []).push(...(source.applications ?? []));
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
            operation.type === "fields" || operation.type === "lifecycle"
              ? operation.type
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
      userErrors: operationResults.length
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
      await new CommandEffects(this.transactionKernel, workflowContext).run("emitUpdated", () =>
        this.emitUpdated(input, changes, workflowContext),
      );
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
        audit: aggregateMutationAudit("cdnConfigurationUpdated", {
          projectId: input.context.projectId,
          action: "UPDATE",
          command: "cdnConfigurationUpdate",
          aggregate: { type: GlobalIdEntity.CdnConfiguration, id: input.cdnConfigurationId },
          operations: changes.auditOperations,
          applications: changes.applications,
        }),
        payload: {
          cdnConfigurationId: input.cdnConfigurationId,
          projectId: input.context.projectId,
          changedOperationTypes: changes.changedOperationTypes,
        },
        context: { organizationId: input.context.organizationId, userId: input.context.userId },
        subject: { type: GlobalIdEntity.CdnConfiguration, id: input.cdnConfigurationId },
        actor: input.context.userId ? { type: "user", id: input.context.userId } : undefined,
        emitKey: `cdnConfiguration:${input.cdnConfigurationId}`,
      },
      {
        source: "workflow",
        workflowId: workflowContext!.commandId!,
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

/** The reason why an operation blocks the whole batch, if there is one. */
function operationError(
  operation: CdnConfigurationUpdateOperation,
  foreignIds: ReadonlySet<string>,
): CdnConfigurationOperationResult["errors"][number] | null {
  const isEmpty = (params: object = {}) =>
    Object.values(params).every((value) => value === undefined);
  switch (operation.type) {
    case "fields":
      return isEmpty(operation.params)
        ? { message: "At least one field is required", field: [], code: "INVALID_OPERATION" }
        : null;
    case "lifecycle":
    case "routingRuleCreate":
      return null;
    case "routingRuleUpdate":
    case "routingRuleDelete":
      if (!operation.routingRuleId) {
        return {
          message: "routingRuleId is required",
          field: ["routingRuleId"],
          code: "INVALID_OPERATION",
        };
      }
      if (foreignIds.has(operation.routingRuleId)) {
        return {
          message: "CDN routing rule does not belong to this configuration",
          field: ["routingRuleId"],
          code: "NOT_FOUND",
        };
      }
      return operation.type === "routingRuleUpdate" && isEmpty(operation.params)
        ? { message: "At least one field is required", field: [], code: "INVALID_OPERATION" }
        : null;
    default:
      return assertNever(operation);
  }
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
