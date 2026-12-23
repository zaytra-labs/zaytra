import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  AdminExtensionDefinitionSchema,
  AdminRemoteBuildSchema,
  AppExtensionDefinitionSchema,
} from "./schema.js";
import { adminExtensionKey, localAdminRemote } from "./descriptor.js";

describe("localAdminRemote", () => {
  it("builds the remote of a built-in App", () => {
    assert.deepEqual(localAdminRemote({ kind: "app", code: "zaytra-smtp" }, "zaytra-smtp"), {
      name: "zaytra_app_zaytra_smtp",
      manifestUrl: "local:zaytra-smtp",
      contentHash: "local",
    });
  });

  it("builds the remote of a platform service UI by module name", () => {
    assert.deepEqual(localAdminRemote({ kind: "service", code: "project" }, "project-settings"), {
      name: "zaytra_service_project_settings",
      manifestUrl: "local:project-settings",
      contentHash: "local",
    });
  });
});

describe("adminExtensionKey", () => {
  it("keys an App by code and a service by module", () => {
    assert.equal(adminExtensionKey({ kind: "app", code: "crm" }, "crm"), "app:crm");
    assert.equal(
      adminExtensionKey({ kind: "service", code: "billing" }, "invoices"),
      "service:invoices",
    );
  });
});

describe("service surfaces", () => {
  const workspace = {
    id: "account",
    slot: "workspace.organization.tabs",
    module: "./tenant",
    label: "Plan",
  };
  const ops = { id: "metrics", slot: "platform.overview.widgets", module: "./metrics" };
  const module = {
    displayName: "Billing",
    slots: [
      { ...workspace, requiredPermissions: [{ resource: "org.billing", action: "read" }] },
      { ...ops, requiredCapabilities: ["billing.accounts:read"] },
    ],
  };
  it("SC-x4sc requires independent access for every workspace and operator placement", () => {
    const definition = AdminExtensionDefinitionSchema.parse(module);
    assert.deepEqual(
      definition.slots.map(({ slot }) => slot),
      [workspace.slot, ops.slot],
    );
    assert.ok(
      AdminExtensionDefinitionSchema.safeParse({
        ...module,
        slots: [{ ...workspace, ownerOnly: true }],
      }).success,
    );
    for (const slot of [
      workspace,
      ops,
      { ...workspace, requiredPermissions: [{ resource: "project.apps", action: "read" }] },
      { ...workspace, requiredCapabilities: ["billing.accounts:read"] },
      { ...ops, ownerOnly: true },
      { ...module.slots[0], requiredScopes: ["installed"] },
      { ...module.slots[1], providerCodes: ["test"] },
    ]) {
      assert.equal(
        AdminExtensionDefinitionSchema.safeParse({ ...module, slots: [slot] }).success,
        false,
      );
    }
    assert.equal(AppExtensionDefinitionSchema.safeParse(module).success, false);
  });
  it("SC-x4sc keeps project permissions separate from workspace and operator access", () => {
    const requiredPermissions = [{ resource: "project.apps", action: "read" }];
    const mixed = { ...module, requiredPermissions, page: { module: "./page" } };
    assert.deepEqual(
      AdminExtensionDefinitionSchema.parse(mixed).requiredPermissions,
      requiredPermissions,
    );
    assert.equal(
      AdminExtensionDefinitionSchema.safeParse({ ...module, requiredPermissions }).success,
      false,
    );
    const remote = { manifestUrl: "local:billing", contentHash: "a".repeat(64) };
    assert.equal(AdminRemoteBuildSchema.safeParse(remote).success, false);
  });

  it("SC-x4sc exposes exactly two fixed recovery operations for services", () => {
    const billingRecovery = { balance: "recoveryBalance", payment: "recoveryPayment" };
    assert.ok(AdminExtensionDefinitionSchema.safeParse({ ...module, billingRecovery }).success);
    for (const extra of [{ portal: "portal" }, { payment: "portal" }, { balance: "arbitrary" }]) {
      assert.equal(
        AdminExtensionDefinitionSchema.safeParse({
          ...module,
          billingRecovery: { ...billingRecovery, ...extra },
        }).success,
        false,
      );
    }
    assert.equal(
      AppExtensionDefinitionSchema.safeParse({ displayName: "App", billingRecovery }).success,
      false,
    );
  });
});
