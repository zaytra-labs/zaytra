import { operatorRoles } from "@zaytra/rbac/operator";

/** Built-in operator roles and their capabilities, as IAM grants them without extensions. */
export const BUILT_IN_ROLES = operatorRoles([]);
export const BUILT_IN_ROLE_NAMES = [...BUILT_IN_ROLES.keys()];
