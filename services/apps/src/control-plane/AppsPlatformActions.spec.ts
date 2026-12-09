import { AppCapabilityContractRegistry, readyAppConfiguration } from "@zaytra/app-sdk";
import { describe, expect, it, jest } from "@jest/globals";
import type { Apps } from "@zaytra/broker-contracts";
import { KernelError, type BrokerCallContext, type ServiceBroker } from "@zaytra/service-runtime";
import type { AppCapabilityContracts } from "../runtime/AppCapabilityContracts.js";
import { AppsRuntimeRouter } from "../runtime/AppsRuntimeRouter.js";
import { AppInstallationStore } from "./AppInstallationStore.js";
import { AppsPlatformActions } from "./AppsPlatformActions.js";

const contracts = new AppCapabilityContractRegistry([
  {
    key: "greeting",
    operations: ["hello", "reconcile"],
    serving: { SERVICING: ["reconcile"] },
    failures: "structured",
  },
]) as AppCapabilityContracts;

describe("AppsPlatformActions capability contracts", () => {
  it("SC-cap1: a non-ADMISSION call allows only an operation from the owner's contract", async () => {
    const invoke = jest.fn(async () => ({ ok: true }));
    const actions = createActions(invoke);

    await expect(
      actions.executeCapability(
        { ...params(), operation: "hello", purpose: "SERVICING" },
        context(),
      ),
    ).rejects.toThrow("Invalid capability invocation");
    await expect(
      actions.executeCapability(
        { ...params(), capability: "unknown", operation: "reconcile", purpose: "SERVICING" },
        context(),
      ),
    ).rejects.toThrow("Invalid capability invocation");
    expect(invoke).not.toHaveBeenCalled();

    await expect(
      actions.executeCapability(
        { ...params(), operation: "reconcile", purpose: "SERVICING" },
        context(),
      ),
    ).resolves.toMatchObject({ capabilityRouteId: "route-1", data: { ok: true } });
  });

  it("SC-cap2: a structured contract passes only the App error code to the owner", async () => {
    const actions = createActions(async () => {
      throw Object.assign(new Error("provider secret"), { code: "PROVIDER_REJECTED" });
    });

    const failure = (await actions
      .executeCapability(params(), context())
      .catch((error: unknown) => error)) as KernelError;
    expect(failure).toBeInstanceOf(KernelError);
    expect(failure.code).toBe("PROVIDER_REJECTED");
    expect(failure.message).not.toContain("secret");
  });

  it("SC-cap3: without a contract the App error is passed unchanged", async () => {
    const error = new Error("App failure");
    const actions = createActions(async () => {
      throw error;
    });

    await expect(
      actions.executeCapability({ ...params(), capability: "unknown" }, context()),
    ).rejects.toBe(error);
  });
});

function createActions(invoke: (...args: never[]) => Promise<unknown>): AppsPlatformActions {
  const installations = {
    resolveActiveProjectCapabilityRouteForInstallation: async () => route(),
    resolveProjectCapabilityRouteForInstallation: async () => route(),
  } as unknown as AppInstallationStore;
  return new AppsPlatformActions(
    {} as ServiceBroker,
    installations,
    { invoke } as unknown as AppsRuntimeRouter,
    contracts,
  );
}

function route() {
  return {
    capabilityRouteId: "route-1",
    installationId: "installation-1",
    appCode: "greeter",
    appVersion: "1.0.0",
    organizationId: "organization-1",
    projectId: "project-1",
    capability: "greeting",
    operation: "hello",
    targetAction: "hello",
    routeRevision: "revision-1",
  };
}

function params(): Apps.ExecuteCapabilityParams {
  return {
    projectId: "project-1",
    capability: "greeting",
    operation: "hello",
    installationId: "installation-1",
    input: {},
  };
}

function context(service = "notifications"): BrokerCallContext {
  return {
    caller: {
      kind: "action",
      service,
    },
  };
}

async function platformHarness() {
  let calls = 0;
  let observedActor: unknown;
  const installation = {
    id: "installation",
    organizationId: "organization",
    projectId: "project",
    appCode: "test-twilio",
    status: "ACTIVE",
    manifestHash: "manifest",
    updatedAt: "revision",
  };
  const actions = new AppsPlatformActions(
    { getActionMetadata: () => ({ readOnly: true }) } as any,
    {
      findById: async () => installation,
      listManifestSnapshots: async () => [
        {
          manifestHash: "manifest",
          manifest: {
            capabilities: [{ key: "greeting" }],
            lifecycle: { readinessAction: "readiness", checkReadinessAction: "checkReadiness" },
          },
        },
      ],
    } as any,
    {
      invoke: async (
        _code: string,
        _action: string,
        input: { capability: string | null },
        ref: { actor?: unknown },
      ) => {
        calls++;
        observedActor = ref.actor;
        return { ...readyAppConfiguration("r1"), capability: input.capability };
      },
    } as any,
    new AppCapabilityContractRegistry() as AppCapabilityContracts,
  );
  const input = {
    installationId: "installation",
    organizationId: "organization",
    projectId: "project",
    capability: "greeting",
  };
  return { actions, input, calls: () => calls, actor: () => observedActor };
}

it("SC-crd3: another project's installation is rejected before calling the App", async () => {
  const h = await platformHarness();
  await expect(
    h.actions.getCapabilityReadiness(
      { ...h.input, projectId: "other-project" },
      { caller: { kind: "action", service: "apps" } },
    ),
  ).rejects.toThrow("FORBIDDEN");
  expect(h.calls()).toBe(0);
});

it("SC-crdb: the check requires a signed context of the current project", async () => {
  const h = await platformHarness();
  await expect(
    h.actions.checkCapabilityReadiness(h.input, { caller: { kind: "action", service: "apps" } }),
  ).rejects.toThrow("FORBIDDEN");
  expect(h.calls()).toBe(0);
});

it("SC-crda: the verified user is passed into the check context", async () => {
  const h = await platformHarness();
  const result = await h.actions.checkCapabilityReadiness(h.input, {
    caller: { kind: "action", service: "apps" },
    adminContext: {
      organizationId: "organization",
      project: { id: "project" },
      user: { id: "user" },
    } as any,
  });
  expect(result.status).toBe("READY");
  expect(h.actor()).toEqual({ type: "USER", id: "user" });
});
