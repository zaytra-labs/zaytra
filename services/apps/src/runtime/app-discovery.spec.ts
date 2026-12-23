import { describe, expect, it } from "@jest/globals";
import { defineAppManifest } from "@zaytra/app-sdk";
import { appWorkflowDeclarations, assertAppApplicationConfig } from "./app-discovery.js";

const manifest = defineAppManifest({
  schemaVersion: 2,
  http: { public: false },
  code: "mailer",
  version: "1.0.0",
  displayName: "Mailer",
  description: "Discovery test",
  icon: { url: "/app-icons/mailer.svg", alt: "Mailer" },
  lifecycle: {
    readinessAction: "readiness",
    checkReadinessAction: "checkReadiness",
    installWorkflow: "install",
    updateWorkflow: "update",
    uninstallWorkflow: "uninstall",
  },
  workflows: {
    install: {},
    update: {},
    uninstall: {},
    sweep: { execution: "queued", group: "operations", queue: "background_operations" },
  },
  secrets: { adminWritable: [] },
});

describe("appWorkflowDeclarations", () => {
  it("SC-apd4: derives DBOS declarations from the workflows manifest", () => {
    expect(appWorkflowDeclarations([{ manifest }])).toEqual([
      ...["install", "update", "uninstall"].map((name) => ({
        name: `apps.mailer.${name}`,
        className: "AppWorkflowActivation",
        configName: `App_mailer_workflow_${name}`,
        policies: [],
        authorization: "tenant",
        serviceAccess: { callers: ["apps"], scope: "project" },
        execution: "direct",
        group: "api",
      })),
      {
        name: "apps.mailer.sweep",
        className: "AppWorkflowActivation",
        configName: "App_mailer_workflow_sweep",
        policies: [],
        authorization: "tenant",
        serviceAccess: { callers: ["apps"], scope: "project" },
        execution: "queued",
        group: "operations",
        queue: "background_operations",
      },
    ]);
  });

  it("requires the lifecycle workflow to be declared", () => {
    expect(() =>
      defineAppManifest({ ...manifest, workflows: { install: {}, update: {} } }),
    ).toThrow("Lifecycle workflow");
  });
});

describe("assertAppApplicationConfig", () => {
  it("SC-apd6: rejects the legacy module key", () => {
    expect(() => assertAppApplicationConfig("mailer", { module: "@zaytra/app-mailer" })).toThrow(
      "services.apps.applications.mailer.module is not supported",
    );
    expect(() => assertAppApplicationConfig("mailer", { enabled: true })).not.toThrow();
  });
});

describe("the admin field of the App manifest", () => {
  const { schemaVersion: _version, ...base } = manifest;

  it("accepts a description of UI embedded in the admin shell", () => {
    const withAdmin = defineAppManifest({
      ...base,
      schemaVersion: 2,
      admin: { displayName: "Mailer", page: { module: "./Page", defaultPath: "connections" } },
    });
    expect(withAdmin.admin?.page).toEqual({ module: "./Page", defaultPath: "connections" });
    expect(withAdmin.admin?.navigation).toEqual([]);
  });

  it("rejects a slot that the admin shell does not declare", () => {
    expect(() =>
      defineAppManifest({
        ...base,
        schemaVersion: 2,
        admin: {
          displayName: "Mailer",
          slots: [{ id: "x", slot: "project.overview.unknown", module: "./X" }],
        },
      }),
    ).toThrow(/project\.overview\.unknown/);
  });
});
