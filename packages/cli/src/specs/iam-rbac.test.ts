import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { it } from "node:test";
import { composeSpec, loadCanonicalSpecs } from "./canonical.js";
import { evaluateChanges, workingTreeSnapshot } from "./changes.js";

const root = fileURLToPath(new URL("../../../../", import.meta.url));
const iam = "specs/canonical/services/iam/";
const aggregate = "workflows/organization-update/OrganizationUpdateWorkflow.ts";
const memberAdmission = "authorization/organizationTransitions.ts";

it("maps changes to each IAM access handler to its own canonical contract", () => {
  const snapshot = workingTreeSnapshot(root);
  // Exercise the real frontmatter without reparsing unrelated services for each single-file change.
  const tree = {
    ...snapshot,
    files: snapshot.files.filter(
      (path) =>
        path.startsWith(iam) ||
        path.startsWith("services/iam/src/") ||
        path === "specs/canonical/shared/durable-workflow.md",
    ),
  };
  function check(name: string, ...handlers: string[]) {
    const spec = name.includes("/") ? name : `${iam}${name}.md`;
    for (const handler of handlers) {
      const file = handler.startsWith("packages/") ? handler : "services/iam/src/" + handler;
      const result = evaluateChanges(tree, [file]);
      assert.ok(
        result.unchangedSpecs.some((item) => item.spec === spec),
        `${file} must select ${spec}`,
      );
    }
  }

  check(
    "contract-rbac",
    "authorization/accessScope.ts",
    "casbin/CasbinEvaluator.ts",
    "authorization/AuthorizationPolicy.ts",
    "authorization/authorizationSnapshot.ts",
    "repositories/authorization/lockAuthorizationFacts.ts",
    "loaders/RoleLoader.ts",
    "repositories/authorization/AuthorizationStateReader.ts",
    "services/RolePermissionPolicy.ts",
  );
  check(
    "query-authorization-check",
    "resolvers/admin/UserQueryResolver.ts",
    "scripts/organization/AuthorizeScript.ts",
    "scripts/organization/BatchAuthorizeScript.ts",
    "services/authorize.ts",
  );
  check(
    "contract-platform-credentials",
    "api/http/admin-context/AdminContextResolver.ts",
    "api/http/admin-context/adminContextHttpPlugin.ts",
    "packages/request-context/src/adminContextEnvelope.ts",
  );
  check(
    "contract-project-read-access",
    "resolvers/admin/ProjectQueryResolver.ts",
    "resolvers/admin/ProjectConnectionResolver.ts",
  );
  check(
    "workflow-organization-update",
    aggregate,
    memberAdmission,
    "services/organizationCommand.ts",
    "services/commandAuthorization.ts",
    "resolvers/admin/OrganizationMutationResolver.ts",
    "workflows/organization-update/scripts/OwnershipTransferScript.ts",
    "workflows/organization-update/scripts/OrganizationUpdateScript.ts",
  );
  for (const [name, script] of [
    ["invite", "MemberInvite"],
    ["remove", "MemberRemove"],
    ["role-change", "MemberRoleChange"],
    ["access-remove", "MemberAccessRemove"],
  ] as const) {
    check(
      "workflow-member-" + name,
      aggregate,
      memberAdmission,
      `workflows/organization-update/scripts/${script}Script.ts`,
    );
  }
  check(
    "workflow-member-access-grant",
    aggregate,
    memberAdmission,
    "services/organizationCommand.ts",
    "services/commandAuthorization.ts",
    "resolvers/admin/OrganizationMutationResolver.ts",
    "api/graphql-admin/schema/organization.graphql",
    "services/RolePermissionPolicy.ts",
  );
  check(
    "contract-organization-members",
    "resolvers/admin/OrganizationResolver.ts",
    "resolvers/admin/MembershipResolver.ts",
    "resolvers/admin/MemberResolver.ts",
    "loaders/MemberLoader.ts",
    "repositories/organization/OrganizationRepository.ts",
    "api/graphql-admin/schema/membership.graphql",
  );
  check(
    "contract-operator-access",
    "workflows/OperatorCommandWorkflow.ts",
    "repositories/user/UserRepository.ts",
    "services/OperatorContext.ts",
    "repositories/user/operatorAccess.ts",
    "packages/service-runtime/src/broker/ServiceBroker.ts",
  );
  for (const verb of ["Create", "Update", "Delete"]) {
    const name = "role-" + verb.toLowerCase();
    check(
      "workflow-" + name,
      aggregate,
      memberAdmission,
      "services/organizationCommand.ts",
      "authorization/organizationRole.ts",
      "resolvers/admin/OrganizationMutationResolver.ts",
    );
  }
  for (const name of [
    "project-create",
    "project-update",
    "project-delete",
    "organization-delete",
  ]) {
    check(
      "workflow-" + name,
      "workflows/mutationPolicies.ts",
      "workflows/mutationAuthorization.ts",
    );
  }
  check(
    "workflow-project-create",
    "workflows/project-create/scripts/ProjectProvisioningScripts.ts",
  );
  check(
    "specs/canonical/shared/durable-workflow.md",
    "packages/workflow-runtime/src/registry/WorkflowRegistry.ts",
  );
});

it("composes first access through the organization aggregate", () => {
  const specs = loadCanonicalSpecs(root);
  const grant = composeSpec(root, "mag1", specs);
  const update = composeSpec(root, "5dkh", specs);
  for (const id of [
    "BR-ag01",
    "BR-ar02",
    "BR-ar03",
    "BR-ar04",
    "BR-ar05",
    "BR-v9km",
    "SC-ag14",
    "SC-ag15",
    "SC-ag16",
    "SC-ag17",
  ]) {
    assert.ok(grant.includes(" " + id + " "), `memberAccessGrant is missing ${id}`);
    assert.ok(update.includes(" " + id + " "));
  }
});

it("composes each matrix example into IAM and each member operation into the update", () => {
  const specs = loadCanonicalSpecs(root);
  const service = composeSpec(root, "3jzx", specs);
  const update = composeSpec(root, "5dkh", specs);
  const matrix = readFileSync(join(root, iam, "contract-rbac.md"), "utf8");
  const rows = [...matrix.matchAll(/^\|\s*`(\w+)`.*?\|\s*(SC-\w{4})\s*\|$/gm)];
  assert.equal(new Set(rows.map((row) => row[1])).size, 18);
  for (const [, operation, scenario] of rows) {
    assert.ok(service.includes("#### " + scenario + " "), `${operation} is missing ${scenario}`);
    if (
      operation === "ownership" ||
      operation.startsWith("member") ||
      operation.startsWith("role")
    ) {
      assert.ok(
        update.includes("#### " + scenario + " "),
        `organizationUpdate is missing ${operation}`,
      );
    }
  }
  for (const id of ["BR-tw01", "BR-om02", "BR-op62", "BR-pc01", "BR-ou50", "BR-ag01"]) {
    assert.ok(service.includes("### " + id + " "), `IAM is missing ${id}`);
  }
});
