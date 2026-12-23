import { beforeAll, expect, it } from "@jest/globals";
import { findResource, registerRbacContribution, roleGrants } from "@zaytra/rbac";
import { domainOf } from "../authorization/accessScope.js";
import { componentCases } from "./support/accessCases.js";
import { delegationPolicy } from "./support/delegationPolicy.js";

// Jest isolates the module registry by suite. Keep the contribution out of the base registry tests.
const cases = componentCases.contributedDelegation;
const grants = cases[0].facts.extraOrgAdminGrants;
const { resource } = grants[0];

beforeAll(() => {
  expect(findResource(resource)).toBeUndefined();
  registerRbacContribution("iam-access-contract-test", {
    resources: { [resource]: { displayName: "Grant reports", description: "Test report access" } },
    roleGrants: { organization: { admin: grants } },
  });
  expect(
    roleGrants("organization")
      .get("admin")
      ?.filter((item) => item.resource === resource),
  ).toEqual(grants);
});

it.each(cases)(
  "SC-rb17 combines contributed and direct permissions in $scope.projectId",
  async ({ actor, scope, facts, operation, expected }) => {
    expect(facts.extraOrgAdminGrants).toEqual(grants);
    const errors = await delegationPolicy(facts).validate({
      subject: actor.userId,
      organizationId: scope.organizationId,
      domain: domainOf(scope),
      permissions: operation.permissions,
      requirePermissions: true,
      fieldPrefix: ["permissions"],
    });
    if (expected.outcome === "denied") {
      expect(errors).toEqual([
        expect.objectContaining({ code: expected.error, field: expected.errorPath }),
      ]);
    } else {
      expect(errors).toEqual([]);
    }
  },
);
