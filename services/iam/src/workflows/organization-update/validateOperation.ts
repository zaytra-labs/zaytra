import { inputErrors } from "../../scripts/organization/inputValidation.js";
import {
  memberInviteInputSchema,
  memberRemoveInputSchema,
  memberRoleChangeInputSchema,
  memberAccessRemoveInputSchema,
  ownershipTransferInputSchema,
} from "./dto/index.js";
import { organizationUpdateInputSchema, type OrganizationUpdateOperation } from "./dto/index.js";

import { roleCreate, roleUpdate, roleDelete } from "../../authorization/organizationRole.js";

const schemas = {
  roleCreate,
  roleUpdate,
  roleDelete,
  fields: organizationUpdateInputSchema,
  ownership: ownershipTransferInputSchema,
  memberInvite: memberInviteInputSchema,
  memberRemove: memberRemoveInputSchema,
  memberAccessGrant: memberRoleChangeInputSchema,
  memberRoleChange: memberRoleChangeInputSchema,
  memberAccessRemove: memberAccessRemoveInputSchema,
};

export function supportedOperation(operation: OrganizationUpdateOperation) {
  return (
    operation != null &&
    typeof operation.type === "string" &&
    Object.hasOwn(schemas, operation.type)
  );
}

export function validateOperation(operation: OrganizationUpdateOperation) {
  if (!supportedOperation(operation)) {
    return [
      {
        code: "INVALID_INPUT",
        message: "Unsupported organization operation",
        field: ["operations"],
      },
    ];
  }
  if (
    operation.type === "fields" &&
    operation.command.name === undefined &&
    operation.command.displayName === undefined &&
    operation.command.logoId === undefined
  ) {
    return [
      {
        code: "INVALID_INPUT",
        message: "At least one field is required",
        field: [...operation.fieldPath],
      },
    ];
  }
  return inputErrors(schemas[operation.type], operation.command).map((error) => ({
    code: error.code,
    message: error.message,
    field:
      error.field[0] === "organizationId"
        ? ["organizationId"]
        : [...operation.fieldPath, ...error.field],
  }));
}
