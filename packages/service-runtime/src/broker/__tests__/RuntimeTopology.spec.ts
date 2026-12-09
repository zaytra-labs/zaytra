import {
  ConfigSchema,
  validateRuntimeTopology,
  resolveServiceRuntime,
  runtimeCanRepresent,
} from "@zaytra/service-config";
import { BrokerManifestStore } from "../BrokerManifestStore.js";

function config() {
  return ConfigSchema.parse({
    global: {
      environment: "development",
      log_level: "debug",
      runtime: "media-worker",
      instance: "test",
    },
    services: { documents: {}, media: {} },
    runtimes: {
      core: {
        services: ["documents", "media"],
        roles: ["api"],
        broker: { base_url: "http://core:8080" },
      },
      "media-worker": {
        services: ["media"],
        roles: ["worker"],
        worker_groups: ["imports"],
      },
    },
  });
}
describe("runtime role topology", () => {
  it("routes worker calls to the API owner while preserving its source identity", () => {
    const topology = validateRuntimeTopology(config());
    expect(topology.localServices).toEqual([]);
    expect(topology.assignedServices).toEqual(["media"]);
    expect(resolveServiceRuntime(config(), "media")).toMatchObject({
      location: "remote",
      targetRuntime: "core",
    });
    expect(runtimeCanRepresent(config(), "media-worker", "media")).toBe(true);
    expect(runtimeCanRepresent(config(), "media-worker", "documents")).toBe(false);
  });
  it("rejects multiple API owners", () => {
    const c = config();
    c.runtimes.other = { ...c.runtimes.core!, services: ["media"] };
    expect(() => validateRuntimeTopology(c)).toThrow("exactly one API owner");
  });
  it("rejects duplicate runtime worker groups", () => {
    const c = config();
    c.runtimes["media-worker"]!.worker_groups = ["imports", "imports"];
    expect(() => ConfigSchema.parse(c)).toThrow("Duplicate worker groups");
  });
  it("rejects an unknown runtime", () => {
    const c = config();
    c.global.runtime = "missing";
    expect(() => validateRuntimeTopology(c)).toThrow("has no assignment");
  });
  it("rejects the removed service runtime format and unknown roles", () => {
    const c = config();
    expect(() => ConfigSchema.parse({ ...c, services: { media: { runtime: {} } } })).toThrow();
    expect(() =>
      ConfigSchema.parse({ ...c, runtimes: { bad: { services: ["media"], roles: ["typo"] } } }),
    ).toThrow();
  });
});

describe("BrokerManifestStore", () => {
  it("does not treat an unavailable catalog as an empty catalog", () => {
    const manifests = new BrokerManifestStore();
    for (const lookup of [
      () => manifests.hasAction("media", "media.read"),
      () => manifests.getAction("media", "media.read"),
      () => manifests.hasWorkflow("media", "media.process"),
    ]) {
      expect(lookup).toThrow('Broker manifest for runtime "media" is unavailable');
    }
    manifests.replace("media", {
      version: "empty",
      runtime: "media",
      actions: {},
      workflows: [],
    });
    expect(manifests.hasAction("media", "media.read")).toBe(false);
    expect(manifests.getAction("media", "media.read")).toBeUndefined();
    expect(manifests.hasWorkflow("media", "media.process")).toBe(false);
  });

  it("replaces a runtime manifest as one complete snapshot", () => {
    const manifests = new BrokerManifestStore();
    manifests.replace("media", {
      version: "one",
      runtime: "media",
      actions: { "media.old": { readOnly: true } },
      workflows: ["media.oldWorkflow"],
    });
    manifests.replace("media", {
      version: "two",
      runtime: "media",
      actions: { "media.current": {} },
      workflows: ["media.currentWorkflow"],
    });

    expect(manifests.hasAction("media", "media.old")).toBe(false);
    expect(manifests.hasAction("media", "media.current")).toBe(true);
    expect(manifests.hasWorkflow("media", "media.oldWorkflow")).toBe(false);
    expect(manifests.hasWorkflow("media", "media.currentWorkflow")).toBe(true);
  });
});

describe("workflow group declarations", () => {
  function declarations(): import("@zaytra/service-config").ServiceDeclaration[] {
    return [
      { service: "documents", roles: ["api"], groups: [], queues: [], workflows: [] },
      {
        service: "media",
        roles: ["api", "worker"],
        groups: ["imports"],
        queues: [
          { name: "parent", group: "imports", globalConcurrency: 1 },
          { name: "child", group: "imports", globalConcurrency: 1 },
        ],
        workflows: [
          {
            name: "media.parent",
            className: "Parent",
            execution: "queued",
            queue: "parent",
            group: "imports",
            policies: [],
            waitsFor: ["media.child"],
          },
          {
            name: "media.child",
            className: "Child",
            execution: "queued",
            queue: "child",
            group: "imports",
            policies: [],
          },
        ],
      },
    ];
  }
  it("allows a parent and child at concurrency one in separate queues", async () => {
    const { validateServiceDeclarations } = await import("@zaytra/service-config");
    expect(() => validateServiceDeclarations(config(), declarations())).not.toThrow();
  });
  it("treats a runtime group missing from one assigned service as a noop", async () => {
    const { resolveRuntimeQueues, validateServiceDeclarations } =
      await import("@zaytra/service-config");
    const c = config();
    const ds = declarations();
    ds[0]!.roles = ["api", "worker"];
    c.runtimes["media-worker"]!.services = ["documents", "media"];
    expect(() => validateServiceDeclarations(c, ds)).not.toThrow();
    expect(resolveRuntimeQueues(ds, c.runtimes["media-worker"]!).listenQueues).toEqual([
      "parent",
      "child",
    ]);
  });
  it("direct commands load on the API owner and workers hosting their service", async () => {
    const { validateServiceDeclarations, runtimeExecutesWorkflow } =
      await import("@zaytra/service-config");
    const ds = declarations();
    ds[1]!.workflows = [
      ...ds[1]!.workflows,
      {
        name: "media.create",
        className: "Create",
        execution: "direct",
        group: "api",
        policies: [],
      },
    ];
    expect(() => validateServiceDeclarations(config(), ds)).not.toThrow();
    const direct = ds[1]!.workflows[2]!;
    expect(runtimeExecutesWorkflow(config().runtimes.core!, "media", direct)).toBe(true);
    expect(runtimeExecutesWorkflow(config().runtimes["media-worker"]!, "media", direct)).toBe(true);
    expect(runtimeExecutesWorkflow(config().runtimes.core!, "other", direct)).toBe(false);
  });
  it("resolves direct queue routes only to workers hosting its service", async () => {
    const { resolveWorkflowApplications, resolveWorkflowQueueApplications } =
      await import("@zaytra/service-config");
    const ds = declarations();
    ds[1]!.workflows = [
      ...ds[1]!.workflows,
      {
        name: "media.create",
        className: "Create",
        execution: "direct",
        group: "api",
        policies: [],
      },
    ];
    ds[0]!.workflows = [
      {
        name: "documents.create",
        className: "DocumentsCreate",
        execution: "direct",
        group: "api",
        policies: [],
      },
    ];
    const c = config();
    c.workflows = { ...c.workflows, app_name: "zaytra" } as NonNullable<typeof c.workflows>;
    expect(resolveWorkflowApplications(c, ds)["media.create"]).toBe("zaytra--core");
    const routes = resolveWorkflowQueueApplications(c, ds);
    expect(routes["media.create"]).toEqual({
      parent: "zaytra--media-worker",
      child: "zaytra--media-worker",
    });
    expect(routes["media.parent"]).toEqual({ parent: "zaytra--media-worker" });
    expect(routes["documents.create"]).toEqual({});
  });
  it("skips workflow-routed queues whose group is not assigned for a direct workflow", async () => {
    const { resolveWorkflowQueueApplications } = await import("@zaytra/service-config");
    const ds = declarations();
    ds[0]!.workflows = [
      {
        name: "documents.create",
        className: "DocumentsCreate",
        execution: "direct",
        group: "api",
        policies: [],
      },
    ];
    ds[1]!.workflows = [
      {
        name: "media.process",
        className: "MediaProcess",
        execution: "queued",
        group: "operations",
        queue: "background_operations",
        partition: "project",
        policies: [],
      },
    ];
    ds[1]!.groups = ["imports", "operations"];
    const c = config();
    c.workflows = { ...c.workflows, app_name: "zaytra" } as NonNullable<typeof c.workflows>;
    c.runtimes["media-worker"]!.worker_groups = ["imports", "operations"];
    const routes = resolveWorkflowQueueApplications(c, ds);
    expect(routes["documents.create"]).toEqual({});
    expect(routes["media.process"]).toEqual({
      background_operations: "zaytra--media-worker",
    });
  });
  it("routes direct workflows to declared queues without a default workflow", async () => {
    const { resolveWorkflowQueueApplications, resolveRuntimeQueues, resolveQueueApplications } =
      await import("@zaytra/service-config");
    const ds = declarations();
    ds[1]!.queues = [...ds[1]!.queues, { name: "adhoc", group: "imports" }];
    ds[1]!.workflows = [
      {
        name: "media.create",
        className: "Create",
        execution: "direct",
        group: "api",
        policies: [],
      },
    ];
    const c = config();
    c.workflows = { ...c.workflows, app_name: "zaytra" } as NonNullable<typeof c.workflows>;
    expect(resolveRuntimeQueues(ds, c.runtimes["media-worker"]!).listenQueues).toEqual([
      "parent",
      "child",
      "adhoc",
    ]);
    expect(resolveWorkflowQueueApplications(c, ds)["media.create"]?.adhoc).toBe(
      "zaytra--media-worker",
    );
    delete c.runtimes["media-worker"]!.worker_groups;
    expect(() => resolveQueueApplications(c, ds)).toThrow("requires exactly one runtime owner");
  });
  it("rejects a queued ancestor waiting on the same queue through a direct command", async () => {
    const { validateServiceDeclarations } = await import("@zaytra/service-config");
    const ds = declarations();
    ds[1]!.workflows[0]!.waitsFor = ["media.direct"];
    ds[1]!.workflows[1]!.queue = "parent";
    ds[1]!.workflows = [
      ...ds[1]!.workflows,
      {
        name: "media.direct",
        className: "Direct",
        execution: "direct",
        group: "api",
        policies: [],
        waitsFor: ["media.child"],
      },
    ];
    expect(() => validateServiceDeclarations(config(), ds)).toThrow("shares queue");
  });
  it("rejects a wait that holds the child's queue slot", async () => {
    const { validateServiceDeclarations } = await import("@zaytra/service-config");
    const ds = declarations();
    ds[1]!.workflows[1]!.queue = "parent";
    expect(() => validateServiceDeclarations(config(), ds)).toThrow("shares queue");
  });
  it("allows waits within a command-partitioned fallback queue", async () => {
    const { validateServiceDeclarations } = await import("@zaytra/service-config");
    const ds = declarations();
    ds[1]!.queues = [
      {
        name: "commands",
        group: "imports",
        partitionConcurrency: 1,
        partitionKeyStrategy: "command",
      },
    ];
    ds[1]!.workflows[0]!.queue = "commands";
    ds[1]!.workflows[1]!.queue = "commands";
    expect(() => validateServiceDeclarations(config(), ds)).not.toThrow();
  });
  it("rejects a command partition strategy on a non-partitioned queue", async () => {
    const { validateServiceDeclarations } = await import("@zaytra/service-config");
    const ds = declarations();
    ds[1]!.queues[0]!.partitionKeyStrategy = "command";
    expect(() => validateServiceDeclarations(config(), ds)).toThrow("requires a partitioned queue");
  });
  it("rejects an undeclared worker group", async () => {
    const { validateServiceDeclarations } = await import("@zaytra/service-config");
    const c = config();
    c.runtimes["media-worker"]!.worker_groups = ["unknown"];
    expect(() => validateServiceDeclarations(c, declarations())).toThrow("Unknown worker group");
  });
  it("rejects an unassigned workflow group", async () => {
    const { validateServiceDeclarations } = await import("@zaytra/service-config");
    const c = config();
    delete c.runtimes["media-worker"];
    expect(() => validateServiceDeclarations(c, declarations())).toThrow("exactly one owner");
  });
});

describe("shared aggregate worker pool", () => {
  function setup() {
    const c = config();
    c.runtimes["media-worker"]!.services = ["documents", "media"];
    c.runtimes["media-worker"]!.worker_groups = ["mutations"];
    const ds: import("@zaytra/service-config").ServiceDeclaration[] = ["documents", "media"].map(
      (service) => ({
        service,
        roles: ["api", "worker"],
        groups: ["mutations"],
        queues: [],
        workflows: [
          {
            name: `${service}.entityUpdate`,
            className: `${service}Update`,
            group: "mutations",
            execution: "queued",
            queue: "aggregate_mutations",
            policies: [],
          },
        ],
      }),
    );
    return { c, ds };
  }
  it("allows every replica of one runtime to execute all aggregate groups", async () => {
    const { validateServiceDeclarations, resolveRuntimeQueues } =
      await import("@zaytra/service-config");
    const { c, ds } = setup();
    expect(() => validateServiceDeclarations(c, ds)).not.toThrow();
    expect(resolveRuntimeQueues(ds, c.runtimes["media-worker"]!).listenQueues).toEqual([
      "aggregate_mutations",
    ]);
  });
  it("rejects partial consumers split between different runtimes", async () => {
    const { validateServiceDeclarations } = await import("@zaytra/service-config");
    const { c, ds } = setup();
    c.runtimes["media-worker"]!.services = ["media"];
    c.runtimes["media-worker"]!.worker_groups = ["mutations"];
    c.runtimes["documents-worker"] = {
      ...c.runtimes["media-worker"]!,
      services: ["documents"],
      worker_groups: ["mutations"],
    };
    expect(() => validateServiceDeclarations(c, ds)).toThrow("one runtime owner");
  });
  it("rejects cross-service waits that can exhaust the shared aggregate queue", async () => {
    const { validateServiceDeclarations } = await import("@zaytra/service-config");
    const { c, ds } = setup();
    ds[0]!.workflows[0]!.waitsFor = ["media.entityUpdate"];
    expect(() => validateServiceDeclarations(c, ds)).toThrow("shares queue");
  });
  it("rejects a service trying to redeclare the bootstrap-owned queue", async () => {
    const { validateServiceDeclarations, aggregateMutationQueue } =
      await import("@zaytra/service-config");
    const { c, ds } = setup();
    ds[0]!.queues = [aggregateMutationQueue];
    expect(() => validateServiceDeclarations(c, ds)).toThrow("owned by bootstrap");
  });
});

describe("shared background worker pool", () => {
  function setup() {
    const c = config();
    c.runtimes["media-worker"]!.services = ["documents", "media"];
    c.runtimes["media-worker"]!.worker_groups = ["operations"];
    const ds: import("@zaytra/service-config").ServiceDeclaration[] = ["documents", "media"].map(
      (service) => ({
        service,
        roles: ["api", "worker"],
        groups: ["operations"],
        queues: [],
        workflows: [
          {
            name: `${service}.process`,
            className: `${service}Process`,
            group: "operations",
            execution: "queued",
            queue: "background_operations",
            partition: "project",
            policies: [],
          },
        ],
      }),
    );
    return { c, ds };
  }

  it("registers one workflow-scoped queue for all background groups", async () => {
    const { validateServiceDeclarations, resolveRuntimeQueues, backgroundOperationsQueue } =
      await import("@zaytra/service-config");
    const { c, ds } = setup();
    expect(() => validateServiceDeclarations(c, ds)).not.toThrow();
    expect(resolveRuntimeQueues(ds, c.runtimes["media-worker"]!)).toEqual({
      queues: [backgroundOperationsQueue],
      listenQueues: ["background_operations"],
    });
  });

  it("requires an isolation scope for every workflow in a shared background queue", async () => {
    const { validateServiceDeclarations } = await import("@zaytra/service-config");
    const { c, ds } = setup();
    delete ds[0]!.workflows[0]!.partition;
    expect(() => validateServiceDeclarations(c, ds)).toThrow("requires a partition scope");
  });

  it("requires the Global suffix for a global workflow and executor class", async () => {
    const { validateServiceDeclarations } = await import("@zaytra/service-config");
    const { c, ds } = setup();
    ds[0]!.workflows[0]!.partition = "global";
    expect(() => validateServiceDeclarations(c, ds)).toThrow(
      "Global workflow must have the Global suffix",
    );
    ds[0]!.workflows[0]!.name = "documents.processGlobal";
    ds[0]!.workflows[0]!.className = "DocumentsProcessGlobalWorkflow";
    expect(() => validateServiceDeclarations(c, ds)).not.toThrow();
  });

  it("routes service-specific consumers through the same physical queue", async () => {
    const {
      validateServiceDeclarations,
      resolveQueueApplications,
      resolveRuntimeQueues,
      resolveWorkflowQueueApplications,
    } = await import("@zaytra/service-config");
    const { c, ds } = setup();
    c.workflows = { ...c.workflows, app_name: "zaytra" } as NonNullable<typeof c.workflows>;
    c.runtimes["media-worker"]!.services = ["media"];
    c.runtimes["media-worker"]!.worker_groups = ["operations"];
    c.runtimes["documents-worker"] = {
      ...c.runtimes["media-worker"]!,
      services: ["documents"],
      worker_groups: ["operations"],
    };
    expect(() => validateServiceDeclarations(c, ds)).not.toThrow();
    expect(resolveQueueApplications(c, ds)).toEqual({ background_operations: null });
    expect(resolveRuntimeQueues(ds, c.runtimes["media-worker"]!).listenQueues).toEqual([
      "background_operations",
    ]);
    expect(resolveRuntimeQueues(ds, c.runtimes["documents-worker"]!).listenQueues).toEqual([
      "background_operations",
    ]);
    expect(resolveWorkflowQueueApplications(c, ds)).toMatchObject({
      "documents.process": { background_operations: "zaytra--documents-worker" },
      "media.process": { background_operations: "zaytra--media-worker" },
    });
  });

  it("does not allow two runtimes to own the same service worker group", async () => {
    const { validateServiceDeclarations } = await import("@zaytra/service-config");
    const { c, ds } = setup();
    c.runtimes["documents-worker"] = {
      ...c.runtimes["media-worker"]!,
      services: ["documents"],
      worker_groups: ["operations"],
    };
    expect(() => validateServiceDeclarations(c, ds)).toThrow(
      "Worker group documents/operations requires exactly one owner",
    );
  });

  it("allows command partitions to wait for each other", async () => {
    const { validateServiceDeclarations } = await import("@zaytra/service-config");
    const { c, ds } = setup();
    ds[0]!.workflows[0]!.waitsFor = ["media.process"];
    expect(() => validateServiceDeclarations(c, ds)).not.toThrow();
  });

  it("rejects service ownership of the shared background queue", async () => {
    const { validateServiceDeclarations, backgroundOperationsQueue } =
      await import("@zaytra/service-config");
    const { c, ds } = setup();
    ds[0]!.queues = [backgroundOperationsQueue];
    expect(() => validateServiceDeclarations(c, ds)).toThrow("owned by bootstrap");
  });
});
