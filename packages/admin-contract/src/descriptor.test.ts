import assert from "node:assert/strict";
import { describe, it } from "node:test";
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
