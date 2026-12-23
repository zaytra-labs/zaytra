import { test } from "node:test";
import assert from "node:assert/strict";
import type { AdminContextClaims, OperatorContext } from "zaytra/context";
import { registerRbacContribution } from "zaytra/rbac";
import type { ServiceBroker } from "zaytra/runtime";
import { requireOperator, tenant } from "../services/billing/src/api/access.js";
import { assertOwner } from "../services/billing/src/provider/owner.js";

test("SC-b4ui workspace and operator access are independent and require no project", () => {
  registerRbacContribution("billing", {
    resources: {
      "org.billing": { displayName: "Billing", description: "Read balances and invoices" },
    },
  });
  const reader = {
    user: { id: "reader" },
    organizationId: "org",
    isOrganizationOwner: false,
    project: null,
    permissions: [{ domain: "org", resource: "org.billing", action: "read" }],
  } as unknown as AdminContextClaims;
  assert.deepEqual(tenant({ adminContext: reader }), { org: "org", owner: false, user: "reader" });
  assert.throws(() => tenant({}), /FORBIDDEN/);
  assert.throws(() => tenant({ adminContext: { ...reader, permissions: [] } }), /FORBIDDEN/);
  assert.throws(() => tenant({ adminContext: { ...reader, organizationId: null } }), /FORBIDDEN/);
  const owner = { ...reader, isOrganizationOwner: true, permissions: [] };
  assert.equal(tenant({ adminContext: owner }).owner, true);
  const support = {
    service: "billing",
    instanceId: "local",
    subject: "support",
    capabilities: ["billing.accounts:read"],
  } as unknown as OperatorContext;
  const account = { ...support, target: { organizationId: "org" } };
  assert.equal(
    requireOperator({ operatorContext: support }, "local", "read", false).subject,
    "support",
  );
  assert.equal(
    requireOperator({ operatorContext: account }, "local", "read", true).target?.organizationId,
    "org",
  );
  for (const actor of [
    undefined,
    support,
    { ...account, service: "other" },
    { ...account, instanceId: "other" },
    { ...account, target: { ...account.target, projectId: "unrelated" } },
  ]) {
    assert.throws(
      () => requireOperator({ operatorContext: actor }, "local", "read", true),
      /FORBIDDEN/,
    );
  }
  assert.throws(
    () => requireOperator({ operatorContext: account }, "local", "read", false),
    /FORBIDDEN/,
  );
  assert.throws(
    () => requireOperator({ operatorContext: account }, "local", "sync", true),
    /FORBIDDEN/,
  );
  const admin = { ...account, capabilities: [...support.capabilities, "billing.accounts:sync"] };
  assert.equal(
    requireOperator({ operatorContext: admin }, "local", "sync", true).target?.organizationId,
    "org",
  );
});

test("SC-b4ui provider rechecks the owner and both hold sources even with a session URL", async () => {
  const state = {
    organizationId: "org",
    ownerUserId: "owner",
    lifecycle: "ACTIVE",
    holds: [
      { source: "BILLING", active: true },
      { source: "OPERATOR", active: false },
    ],
  };
  let verified = true;
  const broker = {
    async call(operation: string, input: unknown) {
      if (operation === "iam.listOrganizationStates") return { items: [state] };
      assert.equal(operation, "iam.getOrganizationOwnerContact");
      assert.deepEqual(input, { organizationId: "org", ownerUserId: state.ownerUserId });
      if (!verified) throw Error("FORBIDDEN");
      return { email: "verified@example.test" };
    },
  } as unknown as ServiceBroker;
  const pay = () => assertOwner(broker, "org", "owner", "payment");
  await pay();
  await assert.rejects(assertOwner(broker, "org", "member", "payment"), /FORBIDDEN/);
  await assert.rejects(assertOwner(broker, "org", "owner", "portal"), /FORBIDDEN/);
  await assert.rejects(assertOwner(broker, "org", "owner", "checkout"), /FORBIDDEN/);
  state.holds[1]!.active = true;
  await assert.rejects(pay(), /FORBIDDEN/);
  state.holds[1]!.active = false;
  state.lifecycle = "PENDING_DELETION";
  await assert.rejects(pay(), /FORBIDDEN/);
  state.lifecycle = "ACTIVE";
  state.ownerUserId = "recipient";
  await assert.rejects(pay(), /FORBIDDEN/);
  state.ownerUserId = "owner";
  verified = false;
  await assert.rejects(pay(), /FORBIDDEN/);
  verified = true;
  state.holds[0]!.active = false;
  await assert.rejects(pay(), /FORBIDDEN/);
  await assertOwner(broker, "org", "owner", "portal");
});
