import { describe, expect, it } from "@jest/globals";
import type { AppExecutionContext, AppManifest } from "@zaytra/app-sdk";
import { ActionRegistry, ServiceBroker } from "@zaytra/service-runtime";
import { AppBrokerFacadeFactory, assertAppEventType } from "./AppBrokerFacadeFactory.js";
import { AppContextRunner } from "./AppContextRunner.js";
import type { PlatformAppInstallationContextProvider } from "./AppInstallationContextProvider.js";
import { AppOutboundAuthorizationError } from "./AppOutboundAuthorizationError.js";

describe("AppBrokerFacadeFactory outbound policy", () => {
  it("rejects App publications of public and internal platform event types", () => {
    expect(() => assertAppEventType("greeterGreeted")).not.toThrow();
    for (const eventType of ["projectUpdated", "roleCreated", "", undefined]) {
      expect(() => assertAppEventType(eventType)).toThrow(AppOutboundAuthorizationError);
    }
  });

  it("SC-e5x7: an App publishes its own event type but no platform event", async () => {
    const started: { workflow: string; params: unknown }[] = [];
    const contextRunner = new AppContextRunner();
    const facade = new AppBrokerFacadeFactory().create({
      appCode: "greeter",
      manifest: { ...manifest(), permissions: ["events.emit"] },
      broker: {
        runWorkflow: async (workflow: string, params: unknown) => {
          started.push({ workflow, params });
          return { eventId: "event-1" };
        },
      } as unknown as ServiceBroker,
      contextRunner,
      installations: {} as PlatformAppInstallationContextProvider,
      scheduleOutcomes: { record: async () => undefined },
    });
    const publish = (eventType: string) =>
      contextRunner.run(
        {
          appCode: "greeter",
          installationId: "installation-1",
          organizationId: "organization-1",
          projectId: "project-1",
          appVersion: "1.0.0",
          grantedScopes: ["events.emit"],
        },
        async () =>
          facade.runWorkflow(
            "events.emit",
            {
              eventType,
              emitKey: "greeting-1",
              payload: { projectId: "project-1" },
              subject: { type: "Greeting", id: "greeting-1" },
            },
            { source: "workflow", workflowId: "parent", stepId: "emit" },
          ),
      );

    for (const eventType of ["projectUpdated", "roleCreated", ""]) {
      await expect(publish(eventType)).rejects.toThrow(AppOutboundAuthorizationError);
    }
    // Nothing reaches Events, so nothing can be stored.
    expect(started).toEqual([]);
    await expect(publish("greeterGreeted")).resolves.toEqual({ eventId: "event-1" });
    expect(started).toEqual([
      {
        workflow: "events.emit",
        params: expect.objectContaining({
          eventType: "greeterGreeted",
          actor: { type: "service", id: "greeter" },
        }),
      },
    ]);
  });

  it("allows only contracts the manifest declares and the installation grants", async () => {
    const registry = new ActionRegistry();
    const appsBroker = new ServiceBroker(registry, {
      serviceName: "apps",
    });
    const iamBroker = new ServiceBroker(registry, {
      serviceName: "iam",
    });
    iamBroker.register("readSnapshot", async () => ({ version: 1 }), { readOnly: true });
    iamBroker.register("updateMember", async () => ({ updated: true }));
    const contextRunner = new AppContextRunner();
    const facade = new AppBrokerFacadeFactory().create({
      appCode: "greeter",
      manifest: manifest(),
      broker: appsBroker,
      contextRunner,
      installations: {} as PlatformAppInstallationContextProvider,
      scheduleOutcomes: { record: async () => undefined },
    });
    const context: AppExecutionContext = {
      appCode: "greeter",
      installationId: "installation-1",
      organizationId: "organization-1",
      projectId: "project-1",
      appVersion: "1.0.0",
      grantedScopes: ["iam.readSnapshot"],
    };

    await expect(
      contextRunner.run(context, () => facade.call("iam.readSnapshot")),
    ).resolves.toEqual({ version: 1 });
    expect(() => contextRunner.run(context, () => facade.call("iam.updateMember"))).toThrow(
      AppOutboundAuthorizationError,
    );
    expect(() => contextRunner.run(context, () => facade.call("iam.deleteMember"))).toThrow(
      AppOutboundAuthorizationError,
    );
  });

  it("SC-apd3: registers only workflows the manifest declares", () => {
    const facade = new AppBrokerFacadeFactory().create({
      appCode: "greeter",
      manifest: manifest(),
      broker: {} as ServiceBroker,
      contextRunner: new AppContextRunner(),
      installations: {} as PlatformAppInstallationContextProvider,
      scheduleOutcomes: { record: async () => undefined },
    });
    expect(() => facade.registerWorkflow("undeclared", { run: () => undefined })).toThrow(
      "APP_WORKFLOW_NOT_DECLARED",
    );
  });
});

function manifest(): AppManifest {
  return {
    schemaVersion: 1,
    http: { public: false },
    secrets: { adminWritable: [] },
    code: "greeter",
    version: "1.0.0",
    displayName: "Greeter",
    description: "Broker facade test",
    lifecycle: { readinessAction: "readiness", checkReadinessAction: "checkReadiness" },
    permissions: ["iam.readSnapshot", "iam.updateMember"],
    capabilities: [],
    workflows: {},
    graphql: { admin: false },
  };
}

it("SC-crdc: checks a read-only registration locally before publishing the broker manifest", () => {
  const factory = new AppBrokerFacadeFactory();
  const facade = factory.create({
    appCode: "greeter",
    manifest: manifest(),
    broker: {
      register: () => undefined,
      getActionMetadata: () => {
        throw new Error("REMOTE_MANIFEST_UNAVAILABLE");
      },
    } as unknown as ServiceBroker,
    contextRunner: new AppContextRunner(),
    installations: {} as PlatformAppInstallationContextProvider,
    scheduleOutcomes: { record: async () => undefined },
  });
  facade.register("readiness", () => ({}), { readOnly: true });
  facade.register("checkReadiness", () => ({}));
  expect(factory.hasReadOnlyAction("greeter", "apps.greeter.readiness")).toBe(true);
  expect(factory.hasReadOnlyAction("greeter", "apps.greeter.checkReadiness")).toBe(false);
});
