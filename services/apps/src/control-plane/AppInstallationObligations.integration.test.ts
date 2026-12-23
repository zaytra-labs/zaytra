import "reflect-metadata";
import { randomBytes, randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, jest } from "@jest/globals";
import { drizzle } from "drizzle-orm/node-postgres";
import {
  AppCapabilityContractRegistry,
  defineAppManifest,
  type AppCapabilityAdmissionCloseResult,
  type AppExecutionContext,
} from "@zaytra/app-sdk";
import * as serviceConfig from "@zaytra/service-config";
import * as runtime from "@zaytra/service-runtime";
import { isolatedPostgres, postgresTestUrl } from "../../../../scripts/testing/postgres.js";
import * as schema from "../repositories/models/index.js";
import type { AppCapabilityContracts } from "../runtime/AppCapabilityContracts.js";

const workflowId = "lifecycle-command";
const step = () => () => undefined;

// Runs the workflow bodies without DBOS: a step is a plain call, a transactional one keeps its
// transaction.
jest.unstable_mockModule("@zaytra/service-runtime", () => ({
  ...runtime,
  BrokerWorkflows: class {
    constructor(readonly broker: unknown) {}
  },
  DBOS: { workflowID: workflowId },
  Workflow: step,
  WorkflowStep: step,
  SideEffectStep: step,
  ChildWorkflowStep: step,
  Policy: step,
  createTransactionalStep:
    (options: { txManager: (self: unknown) => { run<T>(work: () => Promise<T>): Promise<T> } }) =>
    (_target: unknown, _key: unknown, descriptor: PropertyDescriptor) => {
      const work = descriptor.value;
      descriptor.value = function (...args: unknown[]) {
        return options.txManager(this).run(() => work.apply(this, args));
      };
    },
}));
jest.unstable_mockModule("@zaytra/service-config", () => ({
  ...serviceConfig,
  getServiceConfig: () => ({ service: {}, global: { environment: "sandbox" } }),
}));

const { Repository } = await import("../repositories/Repository.js");
const { AppInstallationStore } = await import("./AppInstallationStore.js");
const { AppInstallationSecretStore } = await import("./AppInstallationSecretStore.js");
const { AppInstallationReceiverTokenStore } =
  await import("./AppInstallationReceiverTokenStore.js");
const { AppsPlatformActions } = await import("./AppsPlatformActions.js");
const { snapshotManifest } = await import("./manifest.js");
const { AppsWorkflowKernel } = await import("../workflows/AppsWorkflowKernel.js");
const { AppInstallationLifecycleWorkflow } =
  await import("../workflows/app-installation-lifecycle/AppInstallationLifecycleWorkflow.js");
const { AppSecretRevokeWorkflow } =
  await import("../workflows/secret-revoke/AppSecretRevokeWorkflow.js");

const manifest = defineAppManifest({
  schemaVersion: 2,
  http: { public: false },
  code: "cashier",
  version: "1.0.0",
  displayName: "Cashier",
  description: "Local test",
  icon: { url: "/cashier.svg", alt: "Cashier" },
  lifecycle: { readinessAction: "readiness", checkReadinessAction: "checkReadiness" },
  permissions: [],
  capabilities: [
    {
      key: "payments",
      routingMode: "broadcast",
      operations: { charge: "charge", reconcile: "reconcile" },
    },
  ],
  workflows: {},
  graphql: { admin: false },
  secrets: { adminWritable: [] },
});
const contracts = new AppCapabilityContractRegistry([
  {
    key: "payments",
    operations: ["charge", "reconcile"],
    serving: { SERVICING: ["reconcile"] },
    admission: { closeAction: "orders.closeGate", reopenAction: "orders.reopenGate" },
  },
]) as AppCapabilityContracts;

const integration = postgresTestUrl ? describe : describe.skip;
integration("App installation obligations and secrets", () => {
  let db: Awaited<ReturnType<typeof isolatedPostgres>>;
  let repository: Awaited<ReturnType<typeof Repository.create>>;
  let installations: InstanceType<typeof AppInstallationStore>;
  let secrets: InstanceType<typeof AppInstallationSecretStore>;
  let tokens: InstanceType<typeof AppInstallationReceiverTokenStore>;
  let gate: AppCapabilityAdmissionCloseResult;
  const call = jest.fn(async (action: string, _input: unknown) =>
    action === "orders.closeGate" ? gate : undefined,
  );
  const broker = { call } as never;
  const invoke = jest.fn(async (..._args: unknown[]) => ({ ok: true }));
  const open = { closedByRequest: true, requiredOperations: [], blockers: [] };
  const blocked = { ...open, blockers: [{ reason: "OPEN_ORDERS", count: 2 }] };

  const masterKey = process.env.APPS_SECRET_MASTER_KEY;

  beforeAll(async () => {
    process.env.APPS_SECRET_MASTER_KEY = randomBytes(32).toString("base64url");
    db = await isolatedPostgres("apps");
    repository = await Repository.create({
      db: drizzle(db.pool, { schema }),
      dbosDataSource: undefined as never,
    });
    tokens = new AppInstallationReceiverTokenStore(repository);
    installations = new AppInstallationStore(repository, tokens);
    secrets = new AppInstallationSecretStore(repository, broker);
  }, 30000);
  afterAll(async () => {
    await db?.close();
    if (masterKey === undefined) {
      delete process.env.APPS_SECRET_MASTER_KEY;
    } else {
      process.env.APPS_SECRET_MASTER_KEY = masterKey;
    }
  });
  beforeEach(() => {
    gate = open;
    call.mockClear();
    invoke.mockClear();
  });

  async function install() {
    const { installation, operation } = await installations.beginInstall({
      appCode: manifest.code,
      organizationId: randomUUID(),
      projectId: randomUUID(),
      targetVersion: manifest.version,
      configuration: {},
      grantedScopes: [],
      snapshot: snapshotManifest(manifest),
      idempotencyKey: randomUUID(),
      actor: { type: "SYSTEM" },
    });
    await repository.txManager.run(() => installations.completeOperation(operation.id, manifest));
    const { id: installationId, organizationId, projectId } = installation;
    const scope = { installationId, organizationId, projectId };
    const context: AppExecutionContext = {
      ...scope,
      appCode: manifest.code,
      appVersion: manifest.version,
      grantedScopes: [],
      actor: { type: "USER", id: randomUUID() },
    };
    return { scope, context };
  }
  type Scope = Awaited<ReturnType<typeof install>>["scope"];

  function begin(scope: Scope, type: "SUSPEND" | "UPDATE") {
    return installations.beginExistingOperation({
      installationId: scope.installationId,
      projectId: scope.projectId,
      type,
      expectedStatuses: ["ACTIVE"],
      transitionStatus: type === "SUSPEND" ? "SUSPENDING" : "UPDATING",
      targetVersion: manifest.version,
      idempotencyKey: randomUUID(),
      actor: { type: "SYSTEM" },
    });
  }
  async function suspend(scope: Scope) {
    const { operation } = await begin(scope, "SUSPEND");
    const kernel = new AppsWorkflowKernel(
      repository,
      installations,
      secrets,
      tokens,
      { get: () => ({ status: "READY", definition: { manifest } }) } as never,
      { invoke } as never,
      contracts,
      broker,
    );
    const { organizationId, projectId } = scope;
    const run = new AppInstallationLifecycleWorkflow(broker, kernel, tokens).run({
      ...scope,
      operationId: operation.id,
      operationType: "SUSPEND",
      context: { organizationId, projectId, locale: "en", requestId: randomUUID() },
    });
    return { operationId: operation.id, run };
  }
  function execute(scope: Scope, operation: "charge" | "reconcile") {
    return new AppsPlatformActions(
      broker,
      installations,
      { invoke } as never,
      contracts,
    ).executeCapability(
      {
        projectId: scope.projectId,
        installationId: scope.installationId,
        capability: "payments",
        operation,
        purpose: operation === "reconcile" ? "SERVICING" : "ADMISSION",
        input: {},
      },
      { caller: { kind: "action", service: "orders" } },
    );
  }
  async function activate(context: AppExecutionContext, name: string, value: string) {
    const { secretHandle } = await secrets.stage(context, name, value, new Set());
    return secrets.activate(context, secretHandle, randomUUID());
  }

  it("SC-lcy2 rejects a suspension with an open obligation and keeps the installation working", async () => {
    const { scope } = await install();
    gate = blocked;
    const refused = await suspend(scope);
    await expect(refused.run).rejects.toThrow(
      "There are unfinished obligations: payments:OPEN_ORDERS=2",
    );
    expect(call.mock.calls).toEqual([
      [
        "orders.closeGate",
        {
          ...scope,
          capability: "payments",
          requestId: refused.operationId,
          reason: "SUSPEND",
        },
      ],
      ["orders.reopenGate", { ...scope, capability: "payments", requestId: refused.operationId }],
    ]);
    expect(await installations.findById(scope.installationId)).toMatchObject({
      status: "ACTIVE",
      healthStatus: "HEALTHY",
      lastErrorMessage: "There are unfinished obligations: payments:OPEN_ORDERS=2",
    });
    for (const operation of ["charge", "reconcile"] as const) {
      await expect(execute(scope, operation)).resolves.toMatchObject({ data: { ok: true } });
    }

    // Without obligations the same command suspends the installation and keeps the gate closed.
    gate = open;
    call.mockClear();
    const accepted = await suspend(scope);
    await expect(accepted.run).resolves.toMatchObject({ status: "SUSPENDED" });
    expect(call.mock.calls.map(([action]) => action)).toEqual(["orders.closeGate"]);
    await expect(execute(scope, "charge")).rejects.toThrow();
  });

  it("SC-lcy1 services accepted work during an update and accepts new work only after it", async () => {
    const { scope } = await install();
    const { operation } = await begin(scope, "UPDATE");
    await expect(execute(scope, "reconcile")).resolves.toMatchObject({
      installationId: scope.installationId,
      data: { ok: true },
    });
    expect(invoke).toHaveBeenCalledTimes(1);
    expect(invoke.mock.calls[0]!.slice(0, 2)).toEqual(["cashier", "reconcile"]);
    await expect(execute(scope, "charge")).rejects.toThrow();
    expect(invoke).toHaveBeenCalledTimes(1);

    await repository.txManager.run(() => installations.completeOperation(operation.id, manifest));
    await expect(execute(scope, "charge")).resolves.toMatchObject({ data: { ok: true } });
  });

  it.each([
    ["an open obligation", blocked],
    ["a gate held by another request", { ...open, closedByRequest: false }],
  ])("SC-cap5 keeps a secret active and reopens the gate for %s", async (_case, result) => {
    const { scope, context } = await install();
    const { name } = await activate(context, "signing.v1", "signing-value");
    gate = result;
    call.mockClear();
    await expect(
      new AppSecretRevokeWorkflow(broker, repository, contracts).run({
        ...scope,
        appCode: manifest.code,
        name,
      }),
    ).resolves.toEqual({ revoked: false });
    const request = { ...scope, capability: "payments", requestId: workflowId };
    expect(call.mock.calls).toEqual([
      ["orders.closeGate", { ...request, reason: "SECRET_REVOKE" }],
      ["orders.reopenGate", request],
    ]);
    expect(await secrets.resolve(scope.installationId, manifest.code, name)).toBe("signing-value");
  });

  it("SC-aps3 rejects a new key under the name of a revoked generation", async () => {
    const { scope, context } = await install();
    await activate(context, "signing.v1", "first");
    await repository.secret.revoke(scope.installationId, manifest.code, "signing.v1");
    await expect(activate(context, "signing.v1", "second")).rejects.toThrow(
      "APP_SECRET_NAME_ALREADY_USED",
    );
    await expect(
      secrets.resolve(scope.installationId, manifest.code, "signing.v1"),
    ).rejects.toThrow("is not available");
    await expect(activate(context, "signing.v2", "second")).resolves.toEqual({
      name: "signing.v2",
    });
    expect(await secrets.resolve(scope.installationId, manifest.code, "signing.v2")).toBe("second");
  });

  it("SC-aps4 does not open a ciphertext copied from another installation", async () => {
    const [source, target] = [await install(), await install()];
    await activate(source.context, "signing.v1", "source-value");
    await activate(target.context, "signing.v1", "target-value");
    await db.pool.query(
      `UPDATE apps.app_installation_secrets t SET ciphertext = s.ciphertext
       FROM apps.app_installation_secrets s
       WHERE s.installation_id = $1 AND t.installation_id = $2 AND t.name = s.name`,
      [source.scope.installationId, target.scope.installationId],
    );
    const failure = await secrets
      .resolve(target.scope.installationId, manifest.code, "signing.v1")
      .catch((error: unknown) => error);
    expect(String(failure)).toContain("unable to authenticate data");
    expect(String(failure)).not.toContain("source-value");
    expect(await secrets.resolve(source.scope.installationId, manifest.code, "signing.v1")).toBe(
      "source-value",
    );
  });
});
