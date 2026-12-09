import { jest } from "@jest/globals";
import type { AuthorizeParams } from "@zaytra/rbac";
import { DBOS } from "@zaytra/workflow-runtime";
import { z } from "zod";
import { ActionRegistry } from "../ActionRegistry";
import { ServiceBroker } from "../ServiceBroker";
import type { ActionCallContext, ActionHandler } from "../ActionRegistry";
import { BrokerActions } from "../BrokerActions";
import { Action } from "../../decorators/Action";
import { AuthorizationError, Policy } from "../../decorators/Authorize";
import { ZodSchema } from "../../decorators/ZodSchema";
import type { BrokerAdminContext } from "../WorkflowAuthorization";

class SecuredBrokerActions extends BrokerActions {
  readonly authProvider = {
    subject: "platform-user",
    authorize: jest.fn(async (_params: AuthorizeParams) => true),
  };

  @Action("securedAction", { readOnly: true })
  @ZodSchema(z.object({ value: z.string() }).strict())
  @Policy<{ value: string }>({
    resource: "org.projects",
    action: "read",
    organizationId: "018f8f6d-7980-7000-9000-000000000001",
  })
  async securedAction(
    params: { value: string },
    context: ActionCallContext,
  ): Promise<{ value: string; caller: ActionCallContext["caller"] }> {
    return { value: params.value, caller: context.caller };
  }
}

class SecuredWorkflow {
  @Policy<{ organizationId: string }>({
    resource: "org.projects",
    action: "read",
    organizationId: (_self, params) => params.organizationId,
  })
  @Policy<{ organizationId: string }>({
    resource: "org.roles",
    action: "write",
    organizationId: (_self, params) => params.organizationId,
  })
  async run(_params: { organizationId: string }): Promise<void> {}
}

class OrganizationNameScopedWorkflow {
  @Policy({
    resource: "org.projects",
    action: "read",
    organizationName: "another-organization",
  })
  async run(): Promise<void> {}
}

const createBroker = (options?: { registry?: ActionRegistry }) => {
  const registry = options?.registry ?? new ActionRegistry();
  return new ServiceBroker(registry, { serviceName: "reports" });
};

describe("ServiceBroker", () => {
  it("qualifies local action names on register", () => {
    const registry = new ActionRegistry();
    const broker = createBroker({ registry });
    const handler: ActionHandler = jest.fn();

    broker.register("listMethods", handler);

    expect(registry.list()).toEqual(["reports.listMethods"]);
  });

  it("calls handlers via ActionRegistry", async () => {
    const registry = new ActionRegistry();
    const broker = createBroker({ registry });

    broker.register("listMethods", async (params?: { format: string }) => {
      return { ok: params?.format ?? "n/a" };
    });

    await expect(broker.call("reports.listMethods", { format: "pdf" })).resolves.toEqual({
      ok: "pdf",
    });
  });

  it("assigns caller service identity outside the action payload", async () => {
    const registry = new ActionRegistry();
    const broker = createBroker({ registry });
    const handler: ActionHandler = jest.fn(async (_params, context) => context);

    broker.register("inspectCaller", handler);

    await expect(
      broker.call("reports.inspectCaller", {
        caller: { kind: "event", service: "forged" },
      }),
    ).resolves.toEqual({
      caller: { kind: "action", service: "reports" },
    });
  });

  it("preserves caller context through ZodSchema and Policy decorators", async () => {
    const registry = new ActionRegistry();
    const targetBroker = createBroker({ registry });
    const callerBroker = new ServiceBroker(registry, { serviceName: "project" });
    const actions = new SecuredBrokerActions(targetBroker);
    actions.onModuleInit();
    expect(targetBroker.getActionMetadata("reports.securedAction")).toEqual({ readOnly: true });

    await expect(callerBroker.call("reports.securedAction", { value: "ok" })).resolves.toEqual({
      value: "ok",
      caller: { kind: "action", service: "project" },
    });
  });

  it("uses the immediate service identity for nested broker calls", async () => {
    const registry = new ActionRegistry();
    const projectBroker = new ServiceBroker(registry, { serviceName: "project" });
    const documentsBroker = new ServiceBroker(registry, { serviceName: "documents" });
    const iamBroker = new ServiceBroker(registry, { serviceName: "iam" });

    iamBroker.register("inspectCaller", async (_params, context) => context);
    documentsBroker.register("authorize", async () => documentsBroker.call("iam.inspectCaller"));

    await expect(
      projectBroker.call("documents.authorize", undefined, {
        meta: { correlationId: "nested-request" },
      }),
    ).resolves.toEqual({
      caller: { kind: "action", service: "documents" },
      correlationId: "nested-request",
    });
  });

  it("assigns persisted producer identity to event handler calls", async () => {
    const registry = new ActionRegistry();
    const eventsBroker = new ServiceBroker(registry, { serviceName: "events" });
    const searchBroker = new ServiceBroker(registry, { serviceName: "search" });

    searchBroker.register("documentCreated", async (_params, context) => context);

    await expect(
      eventsBroker.callEvent("search.documentCreated", {}, "documents"),
    ).resolves.toEqual({
      caller: { kind: "event", service: "documents" },
    });
  });

  it("does not let ordinary service brokers forge event caller contexts", async () => {
    const broker = createBroker();

    await expect(broker.callEvent("reports.eventHandler", {}, "documents")).rejects.toThrow(
      "Only events service can dispatch event broker calls",
    );
  });

  it("assigns event source from broker identity instead of workflow payload", async () => {
    const registry = new ActionRegistry();
    const workflow = {};
    const workflowRegistry = {
      getDescriptor: jest.fn(() => ({
        instance: workflow,
        metadata: { name: "emit" },
      })),
      start: jest.fn(async () => ({
        workflowId: "workflow-id",
        getResult: async () => ({ eventId: "event-id" }),
      })),
    };
    const broker = new ServiceBroker(
      registry,
      { serviceName: "documents" },
      workflowRegistry as never,
    );

    await broker.runWorkflow(
      "events.emit",
      { eventType: "documentCreated", source: "forged" },
      { source: "workflow", workflowId: "parent", stepId: "emit" },
    );

    expect(workflowRegistry.start).toHaveBeenCalledWith(
      "events.emit",
      { eventType: "documentCreated", source: "documents" },
      expect.any(Object),
      { attributes: { zaytraSourceService: "documents" } },
      undefined,
    );
  });

  it.each(["runWorkflow", "startWorkflow", "runSaga"] as const)(
    "checks every workflow policy before %s starts DBOS",
    async (method) => {
      const registry = new ActionRegistry();
      const workflow = new SecuredWorkflow();
      const workflowRegistry = {
        getDescriptor: jest.fn(() => ({
          instance: workflow,
          metadata: { name: "secured" },
        })),
        start: jest.fn(async () => ({
          workflowId: "workflow-id",
          getResult: async () => ({ success: true }),
        })),
      };
      const broker = new ServiceBroker(
        registry,
        { serviceName: "reports" },
        workflowRegistry as never,
      );
      const params = { organizationId: "organization-id" };
      const idempotency = {
        source: "workflow" as const,
        workflowId: "parent",
        stepId: "secured",
      };
      const options = {
        adminContext: createAdminContext([
          { domain: "org", resource: "org.roles", action: "write" },
          { domain: "org", resource: "org.projects", action: "read" },
        ]),
      };

      if (method === "runWorkflow") {
        await broker.runWorkflow("reports.secured", params, idempotency, options);
      } else if (method === "startWorkflow") {
        await broker.startWorkflow("reports.secured", params, idempotency, options);
      } else {
        await broker.runSaga("reports.secured", params, idempotency, options);
      }

      expect(workflowRegistry.start).toHaveBeenCalledWith(
        "reports.secured",
        params,
        idempotency,
        { attributes: { zaytraSourceService: "reports" } },
        {
          authorization: {
            kind: "admin",
            subject: "platform-user",
            organizationId: "organization-id",
          },
        },
      );
    },
  );

  it("SC-r9w4: reports an accepted workflow without history as WORKFLOW_RESULT_UNAVAILABLE", async () => {
    const getResult = jest.fn(async () => "result");
    const workflowRegistry = {
      retrieve: jest.fn(() => ({ getStatus: async () => null, getResult })),
    };
    const broker = new ServiceBroker(
      new ActionRegistry(),
      { serviceName: "reports" },
      workflowRegistry as never,
    );

    await expect(broker.getWorkflowResult("reports.build", "removed")).rejects.toMatchObject({
      code: "WORKFLOW_RESULT_UNAVAILABLE",
      workflowId: "removed",
    });
    expect(getResult).not.toHaveBeenCalled();
  });

  it("SC-q4m1: starts a scheduled workflow once per claimed bucket", async () => {
    const run = {
      task: "reports.cleanup",
      scope: "global",
      bucket: "2026-12-08T12:00:00.000Z",
      attempt: 1,
      workflowId: "reports.cleanup:scheduled:global:2026-12-08T12:00:00.000Z:1",
    };
    const scheduledTasks = {
      start: jest.fn(
        async (
          _task: string,
          _options: unknown,
          start: (claimed: typeof run) => Promise<unknown>,
        ) => {
          await start(run);
          return run;
        },
      ),
      complete: jest.fn(async () => undefined),
    };
    const workflowRegistry = {
      scheduledTasks,
      getDescriptor: jest.fn(() => ({ instance: {}, metadata: { name: "cleanup" } })),
      start: jest.fn(async () => ({ workflowId: "accepted", getResult: async () => undefined })),
    };
    const broker = new ServiceBroker(
      new ActionRegistry(),
      { serviceName: "reports" },
      workflowRegistry as never,
    );

    const started = await broker.startScheduledWorkflow("reports.cleanup", {
      periodMs: 3_600_000,
      leaseMs: 60_000,
      input: (claimed) => ({ run: claimed }),
    });

    expect(started).toBe(run);
    expect(scheduledTasks.start).toHaveBeenCalledWith(
      "reports.cleanup",
      expect.objectContaining({ periodMs: 3_600_000, leaseMs: 60_000 }),
      expect.any(Function),
    );
    expect(workflowRegistry.start).toHaveBeenCalledWith(
      "reports.cleanup",
      { run },
      { source: "workflow", workflowId: run.workflowId, stepId: "scheduled" },
      expect.any(Object),
      undefined,
    );
    await broker.completeScheduledTask(run);
    expect(scheduledTasks.complete).toHaveBeenCalledWith(run);
  });

  describe("inside a workflow body", () => {
    const run = {
      task: "reports.cleanup",
      scope: "global",
      bucket: "2026-12-08T12:00:00.000Z",
      attempt: 1,
      workflowId: "reports.cleanup:scheduled:global:2026-12-08T12:00:00.000Z:1",
    };
    const steps: string[] = [];
    beforeEach(() => {
      steps.length = 0;
      jest.spyOn(DBOS, "isInWorkflow").mockReturnValue(true);
      jest.spyOn(DBOS, "runStep").mockImplementation((async (
        step: () => Promise<unknown>,
        config?: { name?: string },
      ) => {
        steps.push(config?.name ?? "");
        return step();
      }) as never);
    });
    afterEach(() => jest.restoreAllMocks());

    const create = () => {
      const workflowRegistry = {
        scheduledTasks: { start: jest.fn(), complete: jest.fn(async () => undefined) },
        getDescriptor: jest.fn(() => ({ instance: {}, metadata: { name: "build" } })),
        start: jest.fn(async () => ({ workflowId: "child", getResult: async () => undefined })),
      };
      const broker = new ServiceBroker(
        new ActionRegistry(),
        { serviceName: "reports" },
        workflowRegistry as never,
      );
      return { broker, workflowRegistry };
    };

    it("SC-r9w5: checkpoints a child start as a durable step", async () => {
      const { broker, workflowRegistry } = create();
      await expect(
        broker.startWorkflow(
          "reports.build",
          {},
          { source: "workflow", workflowId: "p", stepId: "s" },
        ),
      ).resolves.toMatchObject({ workflowId: "child", status: "started" });
      expect(steps).toEqual(["broker.startWorkflow:reports.build"]);
      expect(workflowRegistry.start).toHaveBeenCalledTimes(1);
    });

    it("marks a scheduled bucket done in a durable step", async () => {
      const { broker, workflowRegistry } = create();
      await broker.completeScheduledTask(run);
      expect(steps).toEqual(["scheduledTask.complete"]);
      expect(workflowRegistry.scheduledTasks.complete).toHaveBeenCalledWith(run);
    });

    it("refuses to claim a scheduled bucket outside a scheduler tick", async () => {
      const { broker, workflowRegistry } = create();
      await expect(
        broker.startScheduledWorkflow("reports.cleanup", {
          periodMs: 3_600_000,
          leaseMs: 60_000,
          input: (claimed) => ({ run: claimed }),
        }),
      ).rejects.toThrow("must be started by a scheduler tick");
      expect(workflowRegistry.scheduledTasks.start).not.toHaveBeenCalled();
    });
  });

  it("does not start DBOS when any workflow policy is denied", async () => {
    const registry = new ActionRegistry();
    const workflow = new SecuredWorkflow();
    const workflowRegistry = {
      getDescriptor: jest.fn(() => ({
        instance: workflow,
        metadata: { name: "secured" },
      })),
      start: jest.fn(),
    };
    const broker = new ServiceBroker(
      registry,
      { serviceName: "reports" },
      workflowRegistry as never,
    );

    await expect(
      broker.runWorkflow(
        "reports.secured",
        { organizationId: "organization-id" },
        {
          source: "workflow",
          workflowId: "parent",
          stepId: "secured",
        },
        {
          adminContext: createAdminContext([
            { domain: "org", resource: "org.projects", action: "read" },
          ]),
        },
      ),
    ).rejects.toBeInstanceOf(AuthorizationError);
    expect(workflowRegistry.start).not.toHaveBeenCalled();
  });

  it("does not bind an organizationName-only policy to the current organization ID", async () => {
    const registry = new ActionRegistry();
    const workflowRegistry = {
      getDescriptor: jest.fn(() => ({
        instance: new OrganizationNameScopedWorkflow(),
        metadata: { name: "nameScoped" },
      })),
      start: jest.fn(),
    };
    const broker = new ServiceBroker(
      registry,
      { serviceName: "reports" },
      workflowRegistry as never,
    );

    await expect(
      broker.runWorkflow(
        "reports.nameScoped",
        undefined,
        {
          source: "workflow",
          workflowId: "parent",
          stepId: "name-scoped",
        },
        {
          adminContext: createAdminContext([
            { domain: "org", resource: "org.projects", action: "read" },
          ]),
        },
      ),
    ).rejects.toBeInstanceOf(AuthorizationError);
    expect(workflowRegistry.start).not.toHaveBeenCalled();
  });

  it("revalidates nested workflow policies at the API owner", async () => {
    const registry = new ActionRegistry();
    const workflowRegistry = {
      getDescriptor: jest.fn(() => ({
        instance: new SecuredWorkflow(),
        metadata: { name: "secured" },
      })),
      start: jest.fn(async () => ({
        workflowId: "nested-id",
        getResult: async () => undefined,
      })),
    };
    const broker = new ServiceBroker(
      registry,
      { serviceName: "reports" },
      workflowRegistry as never,
    );
    registry.register("iam.authorize", async () => ({ allowed: true }));
    const workflowContext = {
      authorization: {
        kind: "admin" as const,
        subject: "platform-user",
        organizationId: "organization-id",
        permissions: ["must-not-reach-dbos"],
        jwt: "must-not-reach-dbos",
      },
    };

    await broker.runWorkflow(
      "reports.secured",
      { organizationId: "organization-id" },
      { source: "workflow", workflowId: "root", stepId: "nested" },
      { workflowContext },
    );

    expect(workflowRegistry.start).toHaveBeenCalledWith(
      "reports.secured",
      { organizationId: "organization-id" },
      expect.any(Object),
      { attributes: { zaytraSourceService: "reports" } },
      {
        authorization: {
          kind: "admin",
          subject: "platform-user",
          organizationId: "organization-id",
        },
      },
    );
  });

  it("throws when call action lacks prefix", async () => {
    const broker = createBroker();

    await expect(broker.call("listMethods")).rejects.toThrow(
      'Action "listMethods" must include service prefix',
    );
  });

  it("deregisters actions on shutdown", async () => {
    const registry = new ActionRegistry();
    const broker = createBroker({ registry });

    broker.register("localAction", jest.fn());
    await broker.onModuleDestroy();

    expect(registry.list()).toEqual([]);
  });

  it("exposes action metadata and presence", () => {
    const registry = new ActionRegistry();
    const broker = createBroker({ registry });
    const handler: ActionHandler = jest.fn();

    broker.register("retryableAction", handler, {
      retryPolicy: { maxAttempts: 4, intervalSeconds: 3, backoffRate: 2 },
    });

    expect(broker.hasAction("reports.retryableAction")).toBe(true);
    expect(broker.getActionMetadata("reports.retryableAction")).toEqual({
      retryPolicy: { maxAttempts: 4, intervalSeconds: 3, backoffRate: 2 },
    });
  });

  it("isHealthy returns true", () => {
    const broker = createBroker();
    expect(broker.isHealthy()).toBe(true);
  });

  it("getHealth returns service info", () => {
    const registry = new ActionRegistry();
    const broker = createBroker({ registry });
    broker.register("testAction", jest.fn());

    const health = broker.getHealth();

    expect(health.serviceName).toBe("reports");
    expect(health.registeredActions).toContain("reports.testAction");
    expect(health.inFlight).toBe(0);
  });
});

function createAdminContext(permissions: BrokerAdminContext["permissions"]): BrokerAdminContext {
  return {
    user: { id: "platform-user" },
    organizationId: "organization-id",
    project: null,
    permissions,
    isSiteAdmin: false,
    isOrganizationOwner: false,
  };
}
