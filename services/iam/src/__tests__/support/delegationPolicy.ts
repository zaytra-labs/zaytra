import { snapshotRbacCatalog } from "@zaytra/rbac";
import { scopeOf } from "../../authorization/accessScope.js";
import { AuthorizationPolicy } from "../../authorization/AuthorizationPolicy.js";
import { RolePermissionPolicy } from "../../services/RolePermissionPolicy.js";
import type { AccessCase } from "./accessCases.js";
import { accessSnapshot } from "./accessSnapshot.js";

export function delegationPolicy(facts: AccessCase["facts"]) {
  return {
    validate(input: Parameters<RolePermissionPolicy["validate"]>[0]) {
      const snapshot = accessSnapshot(scopeOf(input.organizationId, input.domain), facts, {
        users: [input.subject],
      });
      return new RolePermissionPolicy(
        new AuthorizationPolicy(snapshot, snapshotRbacCatalog()),
      ).validate(input);
    },
  };
}
