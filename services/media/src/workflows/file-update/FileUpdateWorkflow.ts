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
  emitEvent,
} from "@zaytra/service-runtime";
import { Kernel } from "../../kernel/Kernel.js";
import type { RunScriptContext } from "../../kernel/types.js";
import { TransactionalStep } from "../MediaTransactionalStep.js";
import {
  FileClearErrorScript,
  FileRestoreScript,
  FileUpdateReadScript,
  FileUpdateScript,
  MediaSourceCreateScript,
  MediaSourceDeleteScript,
  MediaSourceUpdateScript,
} from "./scripts/index.js";
import type {
  FileOperationResult,
  FileUpdateChanges,
  FileUpdateOperation,
  FileUpdateWorkflowInput,
  FileUpdateWorkflowResult,
} from "./dto/index.js";

type FileOperationStepResult = DurableStepResult<FileOperationResult, FileUpdateChanges>;

@Injectable()
export class FileUpdateWorkflow extends AggregateUpdateWorkflow<
  FileUpdateWorkflowInput,
  FileUpdateOperation,
  FileOperationResult,
  FileUpdateChanges,
  FileUpdateWorkflowResult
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

  @Workflow("fileUpdate")
  @Policy<FileUpdateWorkflowInput>({
    resource: "project.data",
    action: "write",
    organizationId: (_self, input) => input.context.organizationId,
    domain: (_self, input) => `project:${input.context.projectId}`,
  })
  run(
    input: FileUpdateWorkflowInput,
    workflowContext?: WorkflowExecutionContext,
  ): Promise<FileUpdateWorkflowResult> {
    return this.kernel.runWithWorkflowContext(this.scriptContext(input), () =>
      this.executeAggregateUpdate(input, workflowContext),
    );
  }

  protected operations(input: FileUpdateWorkflowInput): readonly FileUpdateOperation[] {
    return input.operations;
  }

  @TransactionalStep()
  protected prevalidateAggregate(
    input: FileUpdateWorkflowInput,
    registry?: WorkflowExecutionContext,
  ): Promise<AggregatePrevalidation> {
    return this.kernel.repository.commandResults.once(registry, "fileUpdate:validation", () =>
      this.prevalidate(input, this.scriptContext(input)),
    );
  }

  private async prevalidate(
    input: FileUpdateWorkflowInput,
    context: RunScriptContext,
  ): Promise<AggregatePrevalidation> {
    const { exists } = await this.kernel.runScript(
      FileUpdateReadScript,
      { fileId: input.fileId },
      context,
    );
    return exists
      ? { valid: true, errorsByOperationIndex: {}, userErrors: [] }
      : {
          valid: false,
          errorsByOperationIndex: {},
          userErrors: [{ message: "File not found", field: ["fileId"], code: "NOT_FOUND" }],
        };
  }

  protected planOperations(
    operations: readonly AggregateOperationRef<FileUpdateOperation>[],
  ): readonly AggregateOperationPlanItem[] {
    return operations.map(({ position }) => ({ positions: [position] }));
  }

  protected async applyPlanItem(
    input: FileUpdateWorkflowInput,
    item: AggregateOperationPlanItem,
    registry?: WorkflowExecutionContext,
  ): Promise<ReadonlyMap<number, FileOperationStepResult>> {
    if (item.positions.length !== 1) {
      throw new Error("File operations are applied independently");
    }
    const position = item.positions[0]!;
    const result = await this.applyPosition(input, position, registry);
    return new Map([[position, result]]);
  }

  @TransactionalStep()
  private applyPosition(
    input: FileUpdateWorkflowInput,
    position: number,
    registry?: WorkflowExecutionContext,
  ): Promise<FileOperationStepResult> {
    return this.kernel.repository.commandResults.once(
      registry,
      "fileUpdate:" + position,
      async () => {
        const step = await this.applyOperation(
          input.fileId,
          input.operations[position]!,
          position,
          this.scriptContext(input),
        );
        if (step.changes?.auditOperations.length) {
          step.changes.applications = [
            await this.kernel.repository.commandResults.application(
              { type: GlobalIdEntity.File, id: input.fileId },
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
    fileId: string,
    operation: FileUpdateOperation,
    position: number,
    context: RunScriptContext,
  ): Promise<FileOperationStepResult> {
    switch (operation.type) {
      case "fields":
        return this.updateFields(fileId, operation, position, context);
      case "lifecycle":
        return this.updateLifecycle(fileId, operation, position, context);
      case "sourceCreate":
      case "sourceUpdate":
      case "sourceDelete":
        return this.updateSource(fileId, operation, position, context);
      default:
        return assertNever(operation);
    }
  }

  private async updateFields(
    fileId: string,
    operation: Extract<FileUpdateOperation, { type: "fields" }>,
    position: number,
    context: RunScriptContext,
  ): Promise<FileOperationStepResult> {
    const result = await this.kernel.runScript(
      FileUpdateScript,
      { id: fileId, ...operation.params },
      context,
    );
    const errors = prefixErrors(result.userErrors, operation.meta.fieldPrefix);
    return stepResult("fields", errors, result.file?.id, result.changed, {
      position,
      type: operation.type,
      action: "UPDATE",
      changes: Object.keys(operation.params).map((field) => ({
        path: `fields.${field}`,
        kind: "SET" as const,
      })),
    });
  }

  private async updateLifecycle(
    fileId: string,
    operation: Extract<FileUpdateOperation, { type: "lifecycle" }>,
    position: number,
    context: RunScriptContext,
  ): Promise<FileOperationStepResult> {
    const result =
      operation.action === "restore"
        ? await this.kernel.runScript(FileRestoreScript, { id: fileId }, context)
        : await this.kernel.runScript(FileClearErrorScript, { id: fileId }, context);
    const errors = result.error
      ? [
          {
            message: lifecycleErrorMessage(result.error),
            field: [...operation.meta.fieldPrefix],
            code: result.error,
          },
        ]
      : [];
    return stepResult("lifecycle", errors, fileId, true, {
      position,
      type: operation.type,
      action: "UPDATE",
      changes: [
        {
          path: operation.action === "restore" ? "lifecycle.deletionState" : "lifecycle.error",
          kind: "SET",
        },
      ],
    });
  }

  private async updateSource(
    fileId: string,
    operation: Extract<
      FileUpdateOperation,
      { type: "sourceCreate" | "sourceUpdate" | "sourceDelete" }
    >,
    position: number,
    context: RunScriptContext,
  ): Promise<FileOperationStepResult> {
    if (operation.type === "sourceCreate") {
      const result = await this.kernel.runScript(
        MediaSourceCreateScript,
        { mediaFileId: fileId, sourceFileId: operation.sourceFileId, ...operation.values },
        context,
      );
      const errors = prefixErrors(result.userErrors, operation.meta.fieldPrefix);
      return sourceStepResult(errors, result.source, undefined, {
        position,
        type: operation.type,
        action: "CREATE",
        target: result.source
          ? { type: GlobalIdEntity.File, id: result.source.sourceFileId }
          : undefined,
        changes: [],
      });
    }
    if (operation.type === "sourceUpdate") {
      const result = await this.kernel.runScript(
        MediaSourceUpdateScript,
        { mediaFileId: fileId, sourceFileId: operation.sourceFileId, ...operation.values },
        context,
      );
      const errors = prefixErrors(result.userErrors, operation.meta.fieldPrefix);
      return sourceStepResult(errors, result.source, undefined, {
        position,
        type: operation.type,
        action: "UPDATE",
        target: result.source
          ? { type: GlobalIdEntity.File, id: result.source.sourceFileId }
          : undefined,
        changes: Object.keys(operation.values).map((field) => ({
          path: `sources.${operation.sourceFileId}.${field}`,
          kind: "SET" as const,
        })),
      });
    }
    const result = await this.kernel.runScript(
      MediaSourceDeleteScript,
      { mediaFileId: fileId, sourceFileId: operation.sourceFileId },
      context,
    );
    const errors = prefixErrors(result.userErrors, operation.meta.fieldPrefix);
    return sourceStepResult(errors, null, result.deletedSourceFileId ?? undefined, {
      position,
      type: operation.type,
      action: "DELETE",
      target: result.deletedSourceFileId
        ? { type: GlobalIdEntity.File, id: result.deletedSourceFileId }
        : undefined,
      changes: [],
    });
  }

  protected mergeChanges(target: FileUpdateChanges, source: FileUpdateChanges | null): void {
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

  protected initialChanges(): FileUpdateChanges {
    return { changed: false, changedOperationTypes: [], auditOperations: [] };
  }

  protected hasActualChanges(changes: FileUpdateChanges): boolean {
    return changes.changed;
  }

  protected prevalidationFailure(
    _input: FileUpdateWorkflowInput,
    validation: AggregatePrevalidation,
  ): FileUpdateWorkflowResult {
    return {
      file: null,
      operationResults: [],
      userErrors: validation.userErrors as readonly {
        message: string;
        field?: string[];
        code?: string;
      }[],
    };
  }

  protected async successResult(
    input: FileUpdateWorkflowInput,
    results: readonly FileOperationResult[],
    changes: FileUpdateChanges,
    workflowContext?: WorkflowExecutionContext,
  ): Promise<FileUpdateWorkflowResult> {
    if (this.hasActualChanges(changes)) {
      await new CommandEffects(this.transactionKernel, workflowContext).run("emitUpdated", () =>
        this.emitUpdated(input, changes, workflowContext),
      );
    }
    return {
      file: { id: input.fileId },
      operationResults: results,
      userErrors: results.flatMap((result) => result.errors),
    };
  }

  @ChildWorkflowStep()
  private async emitUpdated(
    input: FileUpdateWorkflowInput,
    changes: FileUpdateChanges,
    workflowContext?: WorkflowExecutionContext,
  ): Promise<void> {
    await emitEvent(
      this.broker,
      {
        eventType: "fileUpdated",
        audit: aggregateMutationAudit("fileUpdated", {
          projectId: input.context.projectId,
          action: "UPDATE",
          command: "fileUpdate",
          aggregate: { type: GlobalIdEntity.File, id: input.fileId },
          operations: changes.auditOperations,
          applications: changes.applications,
        }),
        payload: {
          fileId: input.fileId,
          projectId: input.context.projectId,
          changedOperationTypes: changes.changedOperationTypes,
        },
        context: { organizationId: input.context.organizationId, userId: input.context.userId },
        subject: { type: GlobalIdEntity.File, id: input.fileId },
        actor: input.context.userId ? { type: "user", id: input.context.userId } : undefined,
        emitKey: `file:${input.fileId}`,
      },
      {
        source: "workflow",
        workflowId: workflowContext!.commandId!,
        stepId: "emitFileUpdated",
        callId: input.fileId,
        organizationId: input.context.organizationId,
      },
      { workflowContext: eventWorkflowContext(input.context.organizationId, workflowContext) },
    );
  }

  private scriptContext(input: FileUpdateWorkflowInput): RunScriptContext {
    return { ...input.context };
  }
}

function stepResult(
  type: FileOperationResult["type"],
  errors: FileOperationResult["errors"],
  entityId?: string,
  changed = errors.length === 0,
  auditOperation?: FileUpdateChanges["auditOperations"][number],
): FileOperationStepResult {
  const applied = errors.length === 0;
  return {
    result: { type, applied, entityId, errors },
    changes: {
      changed: applied && changed,
      changedOperationTypes: applied && changed ? [type] : [],
      auditOperations: applied && changed && auditOperation ? [auditOperation] : [],
    },
  };
}

function sourceStepResult(
  errors: FileOperationResult["errors"],
  source: FileOperationResult["source"],
  entityId = source?.sourceFileId,
  auditOperation?: FileUpdateChanges["auditOperations"][number],
): FileOperationStepResult {
  const step = stepResult("source", errors, entityId, true, auditOperation);
  return { ...step, result: { ...step.result, source } };
}

function prefixErrors(
  errors: readonly { message: string; field?: string[]; code?: string }[],
  prefix: readonly string[],
) {
  return errors.map((error) => ({
    ...error,
    field: [...prefix, ...(error.field ?? [])],
  }));
}

function lifecycleErrorMessage(code: string): string {
  switch (code) {
    case "FILE_NOT_FOUND":
      return "File not found";
    case "FILE_BEING_DELETED":
      return "File is currently being deleted";
    case "RESTORE_CONFLICT":
      return "An active file already owns this identity";
    case "INVALID_STATE":
      return "File lifecycle operation is not valid in its current state";
    default:
      return "Failed to update file lifecycle";
  }
}

function assertNever(value: never): never {
  throw new Error(`Unsupported file operation: ${JSON.stringify(value)}`);
}
