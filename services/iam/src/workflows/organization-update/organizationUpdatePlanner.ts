import { type AggregatePrevalidation, type UserError } from "@zaytra/service-runtime";
import { getContext } from "../../context/index.js";
import { validateOperation } from "./validateOperation.js";
import { selfModification } from "../../authorization/organizationTransitions.js";
import { previewOrganizationCommand } from "../../services/organizationCommand.js";
import type { OrganizationAggregateUpdateWorkflowInput } from "./dto/index.js";

import type { Repository } from "../../repositories/Repository.js";
import { rejectedValidation } from "./organizationUpdateErrors.js";

export async function planOrganizationUpdate(
  repository: Pick<
    Repository,
    "organization" | "membership" | "role" | "authorization" | "project"
  >,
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
    authorization.kind !== "tenant" ||
    authorization.organizationId !== input.organizationId ||
    !authorization.subject.trim() ||
    input.context.organizationId !== input.organizationId ||
    authorization.subject !== input.context.userId
  ) {
    const error: UserError = {
      code: "UNAUTHENTICATED",
      message: "Verified workflow authorization is required",
      field: null,
    };
    return { valid: false, errorsByOperationIndex: {}, userErrors: [error] };
  }

  for (const [index, operation] of input.operations.entries()) {
    const self = selfModification(operation, authorization.subject, index);
    if (self) {
      return rejectedValidation(input, self);
    }
    const errors = validateOperation(operation);
    if (errors.length) {
      return { valid: false, errorsByOperationIndex: { [index]: errors }, userErrors: errors };
    }
  }
  const decision = await previewOrganizationCommand(repository, {
    organizationId: input.organizationId,
    actorId: authorization.subject,
    operations: input.operations,
  });
  return decision.kind === "rejected"
    ? rejectedValidation(input, decision)
    : { valid: true, errorsByOperationIndex: {}, userErrors: [] };
}
