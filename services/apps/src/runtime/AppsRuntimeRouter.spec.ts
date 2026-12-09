import { describe, expect, it, jest } from "@jest/globals";
import type { AppInstallationContextProvider, AppManifest } from "@zaytra/app-sdk";
import type { ServiceBroker } from "@zaytra/service-runtime";
import { AppRuntimeInvocationError } from "./AppRuntimeInvocationError.js";
import { AppRuntimeRegistry } from "./AppRuntimeRegistry.js";
import { AppsRuntimeRouter } from "./AppsRuntimeRouter.js";

describe("AppsRuntimeRouter", () => {
  it("rejects an action the manifest does not route externally", async () => {
    const resolve = jest.fn(async () => executionContext());
    const callAsApp = jest.fn(async (_action: string, _input: unknown, _context: unknown) => ({
      ok: true,
    }));
    const router = createRouter({ resolve, callAsApp });

    await expect(
      router.invoke("greeter", "internal", {}, { installationId: "installation-1" }),
    ).rejects.toMatchObject({
      code: "APP_ROUTE_UNAVAILABLE",
    } satisfies Partial<AppRuntimeInvocationError>);

    expect(resolve).not.toHaveBeenCalled();
    expect(callAsApp).not.toHaveBeenCalled();
  });

  it("invokes a capability action with scopes restricted to the manifest", async () => {
    const resolve = jest.fn(async () => ({
      ...executionContext(),
      grantedScopes: ["notifications.send", "iam.authorize"],
    }));
    const callAsApp = jest.fn(async (_action: string, _input: unknown, _context: unknown) => ({
      ok: true,
    }));
    const router = createRouter({ resolve, callAsApp });

    await expect(
      router.invoke("greeter", "hello", {}, { installationId: "installation-1" }),
    ).resolves.toEqual({ ok: true });

    expect(callAsApp).toHaveBeenCalledWith(
      "apps.greeter.hello",
      {},
      expect.objectContaining({ grantedScopes: ["notifications.send"] }),
    );
  });
});

function createRouter(input: {
  readonly resolve: unknown;
  readonly callAsApp: unknown;
}): AppsRuntimeRouter {
  const broker = {
    callAsApp: input.callAsApp,
  } as unknown as ServiceBroker;
  const registry = {
    get: () => ({
      status: "READY",
      definition: { manifest: manifest() },
    }),
  } as unknown as AppRuntimeRegistry;
  const installations = {
    resolve: input.resolve,
  } as unknown as AppInstallationContextProvider;
  return new AppsRuntimeRouter(broker, registry, installations);
}

function manifest(): AppManifest {
  return {
    schemaVersion: 1,
    http: { public: false },
    secrets: { adminWritable: [] },
    code: "greeter",
    version: "1.0.0",
    displayName: "Greeter",
    description: "Runtime router test",
    lifecycle: { readinessAction: "readiness", checkReadinessAction: "checkReadiness" },
    permissions: ["notifications.send"],
    capabilities: [
      {
        key: "greeting",
        routingMode: "single",
        operations: { hello: "hello" },
      },
    ],
    workflows: {},
    graphql: { admin: false },
  };
}

function executionContext() {
  return {
    appCode: "greeter",
    installationId: "installation-1",
    organizationId: "organization-1",
    projectId: "project-1",
    appVersion: "1.0.0",
    grantedScopes: [],
  } as const;
}
