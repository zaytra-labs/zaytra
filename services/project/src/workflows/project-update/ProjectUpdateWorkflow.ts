import { GlobalIdEntity } from "@zaytra/graphql-global-id";
import { aggregateMutationAudit } from "@zaytra/event-contracts";
import type { Media } from "@zaytra/broker-contracts";
import { Inject, Injectable } from "@nestjs/common";
import {
  eventWorkflowContext,
  type WorkflowExecutionContext,
  AggregateUpdateWorkflow,
  ChildWorkflowStep,
  DBOS,
  InjectBroker,
  Policy,
  SideEffectStep,
  ServiceBroker,
  Workflow,
  WorkflowStep,
  type AggregateOperationPlanItem,
  type AggregateOperationRef,
  type AggregatePrevalidation,
  type UserError,
  emitEvent,
} from "@zaytra/service-runtime";
import { Kernel } from "../../kernel/Kernel.js";
import type { RunScriptContext } from "../../kernel/types.js";
import { TransactionalStep } from "../ProjectTransactionalStep.js";
import type {
  SanitizedProjectAuditValue,
  ProjectChanges,
  ProjectSemanticSnapshot,
  ProjectUpdateAuditChange,
  ProjectUpdateAuditOperation,
  ProjectUpdateOperation,
  ProjectUpdateOperationResult,
  ProjectUpdateStepResult,
  ProjectUpdateWorkflowInput,
  ProjectUpdateWorkflowOutput,
} from "./dto/index.js";
import {
  ProjectAddressUpdateScript,
  ProjectBrandUpdateScript,
  ProjectContactDetailsUpdateScript,
  ProjectDefaultsUpdateScript,
  ProjectLocaleUpdateScript,
  ProjectUpdateReadScript,
  ProjectUpdateSlugReadScript,
} from "./scripts/index.js";
import {
  projectAddressUpdateSchema,
  projectBrandUpdateSchema,
  projectContactDetailsUpdateSchema,
  projectDefaultsUpdateSchema,
  projectLocaleCreateSchema,
  projectLocaleDeleteSchema,
  projectLocaleSetActiveSchema,
  projectLocaleSetDefaultSchema,
} from "./dto/ProjectSettingsUpdateDto.js";

@Injectable()
export class ProjectUpdateWorkflow extends AggregateUpdateWorkflow<
  ProjectUpdateWorkflowInput,
  ProjectUpdateOperation,
  ProjectUpdateOperationResult,
  ProjectChanges,
  ProjectUpdateWorkflowOutput
> {
  constructor(
    @InjectBroker("project") broker: ServiceBroker,
    @Inject(Kernel) private readonly kernel: Kernel,
  ) {
    super(broker);
  }

  get transactionKernel(): Kernel {
    return this.kernel;
  }

  @Workflow("projectUpdate")
  @Policy<ProjectUpdateWorkflowInput>({
    resource: "project.profile",
    action: "write",
    organizationId: (_self, input) => input.context.organizationId,
    domain: (_self, input) => `project:${input.projectId}`,
  })
  run(
    input: ProjectUpdateWorkflowInput,
    workflowContext?: WorkflowExecutionContext,
  ): Promise<ProjectUpdateWorkflowOutput> {
    const context: RunScriptContext = { ...input.context };
    return this.kernel.runWithWorkflowContext(context, () =>
      this.executeAggregateUpdate(input, workflowContext),
    );
  }

  protected operations(input: ProjectUpdateWorkflowInput): readonly ProjectUpdateOperation[] {
    return input.operations;
  }

  @WorkflowStep()
  protected async prevalidateAggregate(
    input: ProjectUpdateWorkflowInput,
  ): Promise<AggregatePrevalidation> {
    if (input.operations.length === 0) {
      return {
        valid: false,
        errorsByOperationIndex: {},
        userErrors: [
          {
            message: "At least one operation is required",
            code: "REQUIRED",
            field: ["operations"],
          },
        ],
      };
    }
    const snapshot = await this.kernel.runScript(
      ProjectUpdateReadScript,
      { projectId: input.projectId, organizationId: input.context.organizationId },
      input.context,
    );
    if (!snapshot) {
      return {
        valid: false,
        errorsByOperationIndex: {},
        userErrors: [{ message: "Project not found", code: "NOT_FOUND", field: ["projectId"] }],
      };
    }

    const errorsByOperationIndex: Record<number, UserError[]> = {};
    const localeState = new Map(snapshot.locales.map((locale) => [locale.code, locale.isActive]));
    let defaultLocale = snapshot.project.defaultLocale;
    const scope = { projectId: input.projectId, organizationId: input.context.organizationId };

    for (const [position, operation] of input.operations.entries()) {
      const errors = validateOperation(operation, scope);
      if (operation.type === "contactDetailsUpdate" && errors.length === 0) {
        // Ordered prevalidation is intentional because later locale operations
        // are validated against the simulated result of earlier positions.
        // eslint-disable-next-line no-await-in-loop
        const ownerId = await this.kernel.runScript(
          ProjectUpdateSlugReadScript,
          { slug: operation.params.slug },
          input.context,
        );
        if (ownerId && ownerId !== input.projectId) {
          errors.push({
            message: "A project with this slug already exists",
            code: "DUPLICATE_VALUE",
            field: [...operation.meta.fieldPrefix, "slug"],
          });
        }
      }
      if (operation.type === "brandUpdate" && errors.length === 0) {
        // eslint-disable-next-line no-await-in-loop
        errors.push(...(await this.validateBrandMedia(operation, input.projectId)));
      }

      if (errors.length === 0) {
        validateLocaleTransition(operation, localeState, defaultLocale, errors);
        if (errors.length === 0) {
          if (operation.type === "localeCreate") {
            localeState.set(operation.params.code, operation.params.isActive);
          } else if (operation.type === "localeDelete") {
            localeState.delete(operation.params.code);
          } else if (operation.type === "localeSetDefault") {
            localeState.set(operation.params.code, true);
            defaultLocale = operation.params.code;
          } else if (operation.type === "localeSetActive") {
            localeState.set(operation.params.code, operation.params.isActive);
          }
        }
      }

      if (errors.length > 0) {
        errorsByOperationIndex[position] = errors;
      }
    }

    const userErrors = Object.values(errorsByOperationIndex).flat();
    return { valid: userErrors.length === 0, errorsByOperationIndex, userErrors };
  }

  @SideEffectStep()
  private async validateBrandMedia(
    operation: Extract<ProjectUpdateOperation, { type: "brandUpdate" }>,
    projectId: string,
  ): Promise<UserError[]> {
    const fields = [
      ["defaultLogoMediaId", "defaultLogoId"],
      ["squareLogoMediaId", "squareLogoId"],
      ["coverImageMediaId", "coverImageId"],
    ] as const;
    const errors: UserError[] = [];
    for (const [parameter, field] of fields) {
      const fileId = operation.params[parameter];
      if (!fileId) continue;
      // eslint-disable-next-line no-await-in-loop
      const result = await this.broker.call<
        Media.ValidateOwnedFileResult,
        Media.ValidateOwnedFileParams
      >("media.validateOwnedFile", { fileId, owner: { type: "project", id: projectId } });
      if (!result.valid) {
        errors.push({
          message: "Media file was not found in this project",
          code: "NOT_FOUND",
          field: [...operation.meta.fieldPrefix, field],
        });
      }
    }
    return errors;
  }

  protected planOperations(
    operations: readonly AggregateOperationRef<ProjectUpdateOperation>[],
  ): readonly AggregateOperationPlanItem[] {
    return operations.map(({ position }) => ({ positions: [position] }));
  }

  protected async applyPlanItem(
    input: ProjectUpdateWorkflowInput,
    item: AggregateOperationPlanItem,
  ): Promise<ReadonlyMap<number, ProjectUpdateStepResult>> {
    const position = item.positions[0];
    if (item.positions.length !== 1 || position === undefined) {
      throw new Error("Project operations must be applied independently");
    }
    return new Map([
      [
        position,
        await this.applyOperation(input, input.operations[position]!, position, input.context),
      ],
    ]);
  }

  @TransactionalStep()
  private async applyOperation(
    input: ProjectUpdateWorkflowInput,
    operation: ProjectUpdateOperation,
    position: number,
    context: RunScriptContext,
  ): Promise<ProjectUpdateStepResult> {
    const query = { projectId: input.projectId, organizationId: input.context.organizationId };
    const before = await this.kernel.runScript(ProjectUpdateReadScript, query, context);
    if (!before) {
      throw new Error("Project disappeared after durable prevalidation");
    }

    const normalizedOperation = normalizeOperation(operation, query);
    const result = await this.runOperation(input, normalizedOperation, context);
    const errors = prefixErrors(result.userErrors, normalizedOperation.meta.fieldPrefix);
    if (errors.length > 0 || !result.project) {
      return { result: { type: normalizedOperation.type, applied: false, errors }, changes: null };
    }

    const auditOperation = buildAuditOperation(
      normalizedOperation,
      position,
      input.projectId,
      before,
    );
    return {
      result: { type: normalizedOperation.type, applied: auditOperation !== null, errors: [] },
      changes: auditOperation ? { operations: [auditOperation] } : null,
    };
  }

  private runOperation(
    input: ProjectUpdateWorkflowInput,
    operation: ProjectUpdateOperation,
    context: RunScriptContext,
  ) {
    const scope = { projectId: input.projectId, organizationId: input.context.organizationId };
    switch (operation.type) {
      case "contactDetailsUpdate":
        return this.kernel.runScript(
          ProjectContactDetailsUpdateScript,
          { ...operation.params, ...scope },
          context,
        );
      case "addressUpdate":
        return this.kernel.runScript(
          ProjectAddressUpdateScript,
          { ...operation.params, ...scope },
          context,
        );
      case "brandUpdate":
        return this.kernel.runScript(
          ProjectBrandUpdateScript,
          { ...operation.params, ...scope },
          context,
        );
      case "defaultsUpdate":
        return this.kernel.runScript(
          ProjectDefaultsUpdateScript,
          { ...operation.params, ...scope },
          context,
        );
      case "localeCreate":
      case "localeDelete":
      case "localeSetDefault":
      case "localeSetActive":
        return this.kernel.runScript(ProjectLocaleUpdateScript, { ...scope, operation }, context);
    }
    return assertNever(operation);
  }

  protected initialChanges(): ProjectChanges {
    return { operations: [] };
  }

  protected mergeChanges(target: ProjectChanges, source: ProjectChanges | null): void {
    if (source) {
      target.operations.push(...source.operations);
    }
  }

  protected hasActualChanges(changes: ProjectChanges): boolean {
    return changes.operations.length > 0;
  }

  protected prevalidationFailure(
    input: ProjectUpdateWorkflowInput,
    validation: AggregatePrevalidation,
  ): ProjectUpdateWorkflowOutput {
    const aggregateErrors = validation.userErrors as readonly UserError[];
    const hasOperationErrors = Object.keys(validation.errorsByOperationIndex).length > 0;
    const operationResults = input.operations.map((operation, position) => {
      const operationErrors = validation.errorsByOperationIndex[position] as
        readonly UserError[] | undefined;
      return {
        type: operation.type,
        applied: false,
        errors:
          operationErrors && operationErrors.length > 0
            ? operationErrors
            : !hasOperationErrors && aggregateErrors.length > 0
              ? aggregateErrors
              : [
                  {
                    message: "Batch validation failed",
                    code: "BATCH_VALIDATION_FAILED",
                    field: [...operation.meta.fieldPrefix],
                  },
                ],
      };
    });
    return {
      projectId: null,
      operationResults,
      userErrors:
        operationResults.length > 0
          ? operationResults.flatMap(({ errors: operationErrors }) => operationErrors)
          : aggregateErrors,
    };
  }

  protected async successResult(
    input: ProjectUpdateWorkflowInput,
    operationResults: readonly ProjectUpdateOperationResult[],
    changes: ProjectChanges,
    workflowContext?: WorkflowExecutionContext,
  ): Promise<ProjectUpdateWorkflowOutput> {
    if (this.hasActualChanges(changes)) {
      await this.emitProjectUpdated(input, changes, workflowContext);
    }
    // Locale operations are published only after their transactions committed (BR-3b69).
    if (changes.operations.some((operation) => LOCALE_OPERATIONS.has(operation.type))) {
      const locales = await this.readProjectLocales(input);
      if (locales) {
        await this.emitProjectLocalesUpdated(input, locales, workflowContext);
      }
    }
    return {
      projectId: input.projectId,
      operationResults,
      userErrors: operationResults.flatMap(({ errors }) => errors),
    };
  }

  @WorkflowStep()
  private async readProjectLocales(input: ProjectUpdateWorkflowInput): Promise<{
    locales: { code: string; isActive: boolean }[];
    defaultLocale: string;
  } | null> {
    const snapshot = await this.kernel.runScript(
      ProjectUpdateReadScript,
      { projectId: input.projectId, organizationId: input.context.organizationId },
      input.context,
    );
    if (!snapshot) {
      return null;
    }
    return {
      locales: snapshot.locales.map(({ code, isActive }) => ({ code, isActive })),
      defaultLocale: snapshot.project.defaultLocale,
    };
  }

  @ChildWorkflowStep()
  private async emitProjectLocalesUpdated(
    input: ProjectUpdateWorkflowInput,
    locales: { locales: { code: string; isActive: boolean }[]; defaultLocale: string },
    workflowContext?: WorkflowExecutionContext,
  ): Promise<void> {
    await emitEvent(
      this.broker,
      {
        eventType: "projectLocalesUpdated",
        payload: {
          projectId: input.projectId,
          locales: locales.locales,
          defaultLocale: locales.defaultLocale,
        },
        context: { organizationId: input.context.organizationId, userId: input.context.userId },
        subject: { type: GlobalIdEntity.Project, id: input.projectId },
        actor: input.context.userId ? { type: "user", id: input.context.userId } : undefined,
        emitKey: `${DBOS.workflowID}:projectLocales:${input.projectId}`,
      },
      {
        source: "workflow",
        workflowId: DBOS.workflowID!,
        stepId: "emitProjectLocalesUpdated",
        callId: input.projectId,
        organizationId: input.context.organizationId,
      },
      { workflowContext: eventWorkflowContext(input.context.organizationId, workflowContext) },
    );
  }

  @ChildWorkflowStep()
  private async emitProjectUpdated(
    input: ProjectUpdateWorkflowInput,
    changes: ProjectChanges,
    workflowContext?: WorkflowExecutionContext,
  ): Promise<void> {
    await emitEvent(
      this.broker,
      {
        eventType: "projectUpdated",
        payload: {
          projectId: input.projectId,
          audit: aggregateMutationAudit("projectUpdated", {
            projectId: input.context.projectId,
            action: "UPDATE",
            command: "projectUpdate",
            aggregate: { type: GlobalIdEntity.Project, id: input.projectId },
            operations: changes.operations,
          }),
        },
        context: { organizationId: input.context.organizationId, userId: input.context.userId },
        subject: { type: GlobalIdEntity.Project, id: input.projectId },
        actor: input.context.userId ? { type: "user", id: input.context.userId } : undefined,
        emitKey: `project:${input.projectId}`,
      },
      {
        source: "workflow",
        workflowId: DBOS.workflowID!,
        stepId: "emitProjectUpdated",
        callId: input.projectId,
        organizationId: input.context.organizationId,
      },
      { workflowContext: eventWorkflowContext(input.context.organizationId, workflowContext) },
    );
  }
}

const LOCALE_OPERATIONS: ReadonlySet<string> = new Set([
  "localeCreate",
  "localeDelete",
  "localeSetDefault",
  "localeSetActive",
]);

function validateOperation(
  operation: ProjectUpdateOperation,
  scope: { readonly projectId: string; readonly organizationId: string },
): UserError[] {
  const params = { ...operation.params, ...scope };
  const result = (() => {
    switch (operation.type) {
      case "contactDetailsUpdate":
        return projectContactDetailsUpdateSchema.safeParse(params);
      case "addressUpdate":
        return projectAddressUpdateSchema.safeParse(params);
      case "brandUpdate":
        return projectBrandUpdateSchema.safeParse(params);
      case "defaultsUpdate":
        return projectDefaultsUpdateSchema.safeParse(params);
      case "localeCreate":
        return projectLocaleCreateSchema.safeParse(operation.params);
      case "localeDelete":
        return projectLocaleDeleteSchema.safeParse(operation.params);
      case "localeSetDefault":
        return projectLocaleSetDefaultSchema.safeParse(operation.params);
      case "localeSetActive":
        return projectLocaleSetActiveSchema.safeParse(operation.params);
    }
    return assertNever(operation);
  })();

  if (result.success) {
    return [];
  }
  return result.error.issues.map((issue) => ({
    message: issue.message,
    code: "INVALID_INPUT",
    field: [...operation.meta.fieldPrefix, ...issue.path.map(String)],
  }));
}

function validateLocaleTransition(
  operation: ProjectUpdateOperation,
  locales: ReadonlyMap<string, boolean>,
  defaultLocale: string,
  errors: UserError[],
): void {
  switch (operation.type) {
    case "localeCreate":
      if (locales.has(operation.params.code)) {
        errors.push(
          localeError(operation, "Language is already configured", "LOCALE_ALREADY_EXISTS"),
        );
      }
      return;
    case "localeDelete":
      if (operation.params.code === defaultLocale) {
        errors.push(
          localeError(
            operation,
            "The default language cannot be deleted",
            "DEFAULT_LOCALE_DELETE_FORBIDDEN",
          ),
        );
      } else if (!locales.has(operation.params.code)) {
        errors.push(localeError(operation, "Language not found", "NOT_FOUND"));
      }
      return;
    case "localeSetDefault":
      if (!locales.has(operation.params.code)) {
        errors.push(
          localeError(operation, "Language is not configured for the project", "LOCALE_NOT_FOUND"),
        );
      }
      return;
    case "localeSetActive":
      if (!locales.has(operation.params.code)) {
        errors.push(
          localeError(operation, "Language is not configured for the project", "LOCALE_NOT_FOUND"),
        );
      } else if (!operation.params.isActive && operation.params.code === defaultLocale) {
        errors.push(
          localeError(
            operation,
            "The default language cannot be deactivated",
            "DEFAULT_LOCALE_DEACTIVATE_FORBIDDEN",
          ),
        );
      }
      return;
    case "contactDetailsUpdate":
    case "addressUpdate":
    case "brandUpdate":
    case "defaultsUpdate":
      return;
  }
  assertNever(operation);
}

function localeError(
  operation: Extract<
    ProjectUpdateOperation,
    {
      readonly type: "localeCreate" | "localeDelete" | "localeSetDefault" | "localeSetActive";
    }
  >,
  message: string,
  code: string,
): UserError {
  return { message, code, field: [...operation.meta.fieldPrefix, "code"] };
}

function assertNever(value: never): never {
  throw new Error(`Unsupported project update operation: ${JSON.stringify(value)}`);
}

function buildAuditOperation(
  operation: ProjectUpdateOperation,
  position: number,
  projectId: string,
  before: ProjectSemanticSnapshot,
): ProjectUpdateAuditOperation | null {
  const previous = operationState(before, operation);
  const next = operationNextState(operation);
  const prefix = auditPrefix(operation);
  const changes = diffState(prefix, previous, next);
  if (changes.length === 0) {
    return null;
  }
  const localeCode = "code" in operation.params ? operation.params.code : null;
  return {
    position,
    type: operation.type,
    action:
      operation.type === "localeCreate"
        ? "CREATE"
        : operation.type === "localeDelete"
          ? "DELETE"
          : "UPDATE",
    target: localeCode
      ? { type: GlobalIdEntity.ProjectLocale, id: localeCode }
      : { type: GlobalIdEntity.Project, id: projectId },
    changes,
  };
}

function normalizeOperation(
  operation: ProjectUpdateOperation,
  scope: { readonly projectId: string; readonly organizationId: string },
): ProjectUpdateOperation {
  switch (operation.type) {
    case "contactDetailsUpdate":
      return {
        ...operation,
        params: stripScope(
          projectContactDetailsUpdateSchema.parse({ ...operation.params, ...scope }),
        ),
      };
    case "addressUpdate":
      return {
        ...operation,
        params: stripScope(projectAddressUpdateSchema.parse({ ...operation.params, ...scope })),
      };
    case "brandUpdate":
      return {
        ...operation,
        params: stripScope(projectBrandUpdateSchema.parse({ ...operation.params, ...scope })),
      };
    case "defaultsUpdate":
      return {
        ...operation,
        params: stripScope(projectDefaultsUpdateSchema.parse({ ...operation.params, ...scope })),
      };
    case "localeCreate":
      return { ...operation, params: projectLocaleCreateSchema.parse(operation.params) };
    case "localeDelete":
      return { ...operation, params: projectLocaleDeleteSchema.parse(operation.params) };
    case "localeSetDefault":
      return { ...operation, params: projectLocaleSetDefaultSchema.parse(operation.params) };
    case "localeSetActive":
      return { ...operation, params: projectLocaleSetActiveSchema.parse(operation.params) };
  }
  return assertNever(operation);
}

function stripScope<T extends { readonly projectId: string; readonly organizationId: string }>(
  params: T,
): Omit<T, "projectId" | "organizationId"> {
  const { projectId: _projectId, organizationId: _organizationId, ...operationParams } = params;
  return operationParams;
}

function operationNextState(operation: ProjectUpdateOperation): Readonly<Record<string, unknown>> {
  switch (operation.type) {
    case "contactDetailsUpdate":
      return {
        name: operation.params.name,
        slug: operation.params.slug,
        email: operation.params.email,
        phoneNumbers: operation.params.phoneNumbers,
      };
    case "addressUpdate":
      return operation.params;
    case "brandUpdate":
      return operation.params;
    case "defaultsUpdate":
      return operation.params;
    case "localeCreate":
      return { code: operation.params.code, isActive: operation.params.isActive };
    case "localeDelete":
      return {};
    case "localeSetDefault":
      return { defaultLocale: operation.params.code, isActive: true };
    case "localeSetActive":
      return { isActive: operation.params.isActive };
  }
  return assertNever(operation);
}

function operationState(snapshot: ProjectSemanticSnapshot, operation: ProjectUpdateOperation) {
  switch (operation.type) {
    case "contactDetailsUpdate":
      return {
        name: snapshot.project.displayName,
        slug: snapshot.project.name,
        email: snapshot.project.email,
        phoneNumbers: snapshot.phones,
      };
    case "addressUpdate":
      return snapshot.address ?? {};
    case "brandUpdate":
      return { ...snapshot.brand, socialLinks: snapshot.socialLinks };
    case "defaultsUpdate":
      return { timezone: snapshot.project.timezone };
    case "localeCreate":
    case "localeDelete":
    case "localeSetActive": {
      const locale = snapshot.locales.find(({ code }) => code === operation.params.code);
      return locale ? { code: locale.code, isActive: locale.isActive } : {};
    }
    case "localeSetDefault": {
      const locale = snapshot.locales.find(({ code }) => code === operation.params.code);
      return {
        defaultLocale: snapshot.project.defaultLocale,
        isActive: locale?.isActive ?? null,
      };
    }
  }
  return assertNever(operation);
}

function auditPrefix(operation: ProjectUpdateOperation): string {
  switch (operation.type) {
    case "contactDetailsUpdate":
      return "contactDetails";
    case "addressUpdate":
      return "address";
    case "brandUpdate":
      return "brand";
    case "defaultsUpdate":
      return "defaults";
    case "localeCreate":
    case "localeDelete":
    case "localeSetDefault":
    case "localeSetActive":
      return `locales.${operation.params.code}`;
  }
  return assertNever(operation);
}

function diffState(
  prefix: string,
  before: Readonly<Record<string, unknown>>,
  after: Readonly<Record<string, unknown>>,
): ProjectUpdateAuditChange[] {
  const changes: ProjectUpdateAuditChange[] = [];
  // This array is newly allocated and sorting it cannot mutate caller-owned state.
  // eslint-disable-next-line unicorn/no-array-sort
  const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])].sort();
  for (const key of keys) {
    if (semanticEqual(before[key], after[key])) {
      continue;
    }
    const path = `${prefix}.${key}`;
    changes.push({
      path,
      kind: before[key] === undefined ? "ADD" : after[key] === undefined ? "REMOVE" : "SET",
      ...(before[key] !== undefined && { before: sanitizeAuditValue(path, before[key]) }),
      ...(after[key] !== undefined && { after: sanitizeAuditValue(path, after[key]) }),
    });
  }
  return changes;
}

function sanitizeAuditValue(path: string, value: unknown): SanitizedProjectAuditValue {
  if (
    path.startsWith("address.") ||
    path === "contactDetails.email" ||
    path === "contactDetails.phoneNumbers" ||
    path === "brand.slogan" ||
    path === "brand.shortDescription" ||
    path === "brand.socialLinks"
  ) {
    return { state: "OMITTED" };
  }
  if (
    path.startsWith("contactDetails.") ||
    path.startsWith("brand.") ||
    path.startsWith("defaults.") ||
    path.startsWith("locales.")
  ) {
    return { state: "VISIBLE", value };
  }
  throw new Error(`Audit field is not allowlisted: ${path}`);
}

function semanticEqual(left: unknown, right: unknown): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

function prefixErrors(errors: readonly UserError[], prefix: readonly string[]): UserError[] {
  return errors.map((error) => ({
    ...error,
    field: error.field ? [...prefix, ...error.field] : [...prefix],
  }));
}
