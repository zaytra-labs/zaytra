import { organizationUpdateOutcome } from "../../authorization/organizationUpdateOutcome.js";
import type { Media } from "@zaytra/broker-contracts";
import { type AggregatePrevalidation, type UserError } from "@zaytra/service-runtime";
import type { RejectedOperation } from "../../authorization/operationAccess.js";
import type {
  OrganizationAggregateUpdateWorkflowInput,
  OrganizationUpdateOperation,
} from "./dto/index.js";

import type { Rejection, OrganizationUpdateStepResult } from "./organizationUpdateTypes.js";
export function invalidResult(
  input: OrganizationAggregateUpdateWorkflowInput,
  validation: AggregatePrevalidation,
) {
  const userErrors = validation.userErrors as UserError[];
  return {
    organization: null,
    operationResults: input.operations.map((op) => failedOperation(op, userErrors).result),
    userErrors,
  };
}

export function rejection(
  input: OrganizationAggregateUpdateWorkflowInput,
  position: number,
  errors: readonly UserError[],
  applied: readonly number[] = [],
): Rejection {
  const result = organizationUpdateOutcome.parse({
    kind: "rejected",
    operations: input.operations.map((op, i) => {
      const step = { type: op.type, applied: false };
      if (i === position) {
        return { ...step, status: "rejected", errors };
      }
      if (applied.includes(i)) {
        return {
          ...step,
          status: "rolledBack",
          errors: [
            { code: "BATCH_ROLLED_BACK", message: "Group was rolled back", field: op.fieldPath },
          ],
        };
      }
      return {
        ...step,
        status: "skipped",
        errors: [{ code: "BATCH_SKIPPED", message: "Group was rejected", field: op.fieldPath }],
      };
    }),
  });
  if (result.kind !== "rejected") {
    throw new Error("Invalid rejection");
  }
  return result;
}

export function rejectedValidation(
  input: OrganizationAggregateUpdateWorkflowInput,
  failure: RejectedOperation,
): AggregatePrevalidation {
  const operation = input.operations[failure.position]!;
  const errors = prefixOperationErrors(
    [{ ...failure.error, field: failure.error.field ?? [] }],
    operation,
  );
  return {
    valid: false,
    errorsByOperationIndex: { [failure.position]: errors },
    userErrors: errors,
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

export function prefixOperationErrors(
  errors: readonly UserError[],
  operation: OrganizationUpdateOperation,
): readonly UserError[] {
  return errors.map((error) => {
    if (error.field === null) {
      return error;
    }
    const field =
      error.field[0] === "organizationId"
        ? ["organizationId"]
        : [...operation.fieldPath, ...error.field];
    return { ...error, field };
  });
}

export function mediaLinkError(
  code: Media.LogoAttachmentResult["code"],
  fieldPath: readonly string[],
): UserError {
  switch (code) {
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
    case "RELEASED":
    case "LINKED":
      return {
        code: "MEDIA_LINK_FAILED",
        message: "Unable to attach media file",
        field: [...fieldPath, "logoId"],
      };
  }
}
