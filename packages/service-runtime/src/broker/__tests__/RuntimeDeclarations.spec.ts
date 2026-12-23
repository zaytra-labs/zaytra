import { readFileSync, readdirSync, existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import yaml from "js-yaml";
import {
  getConfig,
  clearConfigCache,
  validateRuntimeTopology,
  validateServiceDeclarations,
  resolveRuntimeQueues,
  sharedWorkflowQueues,
  resolveWorkflowQueueApplications,
  resolveQueueApplications,
  AGGREGATE_MUTATIONS_QUEUE,
  aggregateMutationQueue,
  backgroundOperationsQueue,
  BACKGROUND_OPERATIONS_QUEUE,
  BACKGROUND_MAINTENANCE_QUEUE,
  RuntimeConfigSchema,
  resolveWorkflowApplications,
  workflowApplicationName,
  workflowConductorKey,
  serviceHasRole,
  type ServiceDeclaration,
} from "@zaytra/service-config";

const root = resolve(process.cwd(), "../..");
/**
 * Pure catalog modules must be loadable without Nest, DBOS or service initialization. They may
 * import only sibling pure modules of the same service by relative path.
 */
function loadPureModule(file: string): Record<string, unknown> {
  const exports: Record<string, unknown> = {};
  const compiled = ts.transpileModule(readFileSync(file, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS },
  }).outputText;
  const require = (specifier: string) => {
    if (!specifier.startsWith("./") && !specifier.startsWith("../")) {
      throw new Error(
        `${file} imports "${specifier}"; pure catalogs may import only relative modules`,
      );
    }
    return loadPureModule(resolve(dirname(file), specifier.replace(/\.js$/, ".ts")));
  };
  runInNewContext(compiled, { exports, require });
  return exports;
}
function declaration(service: string): ServiceDeclaration {
  const source = resolve(root, "services", service, "src/runtime-declaration.ts");
  if (existsSync(source)) {
    return loadPureModule(source).runtimeDeclaration as ServiceDeclaration;
  }
  // The build writes the declaration of a `defineService` service.
  const generated = resolve(root, ".zaytra/build/services", service, "declaration.json");
  return JSON.parse(readFileSync(generated, "utf8"));
}
it.each(["zaytra.yml", "zaytra.e2e.yml"])(
  "validates every workflow and worker group in %s",
  (file) => {
    const previous = process.env.CONFIG_FILE;
    process.env.CONFIG_FILE = file;
    clearConfigCache();
    const config = getConfig();
    if (previous === undefined) {
      delete process.env.CONFIG_FILE;
    } else {
      process.env.CONFIG_FILE = previous;
    }
    clearConfigCache();
    const declarations = Object.keys(config.services).map((service) =>
      declaration(service === "test" ? "bootstrap" : service),
    );
    expect(() => validateRuntimeTopology(config)).not.toThrow();
    expect(() => validateServiceDeclarations(config, declarations)).not.toThrow();
    const iam = declarations.find((service) => service.service === "iam")!;
    const invalid = declarations.map((service) =>
      service !== iam
        ? service
        : {
            ...service,
            workflows: service.workflows.map((workflow) =>
              workflow.commandAdmission
                ? { ...workflow, commandAdmission: { ...workflow.commandAdmission, windowMs: 0 } }
                : workflow,
            ),
          },
    );
    expect(() => validateServiceDeclarations(config, invalid)).toThrow(/Invalid command admission/);
    const foreignEvent = declarations.map((service) =>
      service !== iam
        ? service
        : {
            ...service,
            contributions: {
              ...service.contributions,
              instanceEvents: ["operations.policyChanged"],
            },
          },
    );
    expect(() => validateServiceDeclarations(config, foreignEvent)).toThrow(
      /Invalid instance event owner/,
    );
    const provision = declarations
      .flatMap((d) => d.workflows)
      .find((w) => w.name === "iam.organizationCreate")!;
    expect(provision).toMatchObject({
      execution: "direct",
      group: "api",
      waitsFor: expect.arrayContaining(["operations.applyEntitlements"]),
    });
    const queued = declarations.map((d) => ({
      ...d,
      workflows: d.workflows.map((w) =>
        w === provision
          ? {
              ...w,
              execution: "queued" as const,
              group: "mutations" as const,
              queue: AGGREGATE_MUTATIONS_QUEUE,
            }
          : w,
      ),
    }));
    expect(() => validateServiceDeclarations(config, queued)).toThrow(/Workflow wait shares queue/);
  },
);
it("ships a pure catalog for every service module", () => {
  for (const service of readdirSync(resolve(root, "services"))) {
    if (!existsSync(resolve(root, "services", service, "src", `${service}.module.ts`))) {
      continue;
    }
    expect(declaration(service).service).toBe(service === "bootstrap" ? "test" : service);
  }
});
it("SC-v5r8: ordinary creates run directly while background workflows retain explicit queues", () => {
  for (const service of readdirSync(resolve(root, "services"))) {
    if (!existsSync(resolve(root, "services", service, "src/runtime-declaration.ts"))) {
      continue;
    }
    const current = declaration(service);
    expect(current.queues.filter((queue) => queue.name.endsWith("_commands"))).toEqual([]);
    for (const workflow of current.workflows) {
      if (workflow.execution === "direct") {
        expect(workflow.queue).toBeUndefined();
        expect(workflow.group).toBe("api");
      } else {
        expect(workflow.execution).toBe("queued");
        expect(workflow.queue).toBeTruthy();
      }
    }
  }
  for (const name of ["iam.fileReferencesCleanup"]) {
    expect(declaration("iam").workflows.find((workflow) => workflow.name === name)?.execution).toBe(
      "direct",
    );
  }
  expect(
    declaration("iam").workflows.find((w) => w.name === "iam.applicationUserCreatedEvent")
      ?.execution,
  ).toBe("queued");
  const byName = new Map(
    ["iam", "media", "notifications"]
      .flatMap((service) => declaration(service).workflows)
      .map((workflow) => [workflow.name, workflow]),
  );
  expect(byName.get("iam.organizationCreate")).toMatchObject({ execution: "direct" });
  for (const name of ["iam.organizationUpdate", "iam.organizationDelete"]) {
    // The caller names the aggregate: the workflow has no partition of its own.
    expect(byName.get(name)).toMatchObject({
      execution: "queued",
      queue: AGGREGATE_MUTATIONS_QUEUE,
    });
    expect(byName.get(name)).not.toHaveProperty("partition");
  }
  expect(aggregateMutationQueue).toMatchObject({ partitionConcurrency: 1 });
});

it("SC-c9k6 SC-r2v8: long operations declare the entity that keeps their order", () => {
  const partition = (name: string) => {
    const workflow = declaration(name.split(".")[0]!).workflows.find((w) => w.name === name)!;
    const discriminator =
      "partitionDiscriminatorPath" in workflow ? workflow.partitionDiscriminatorPath : undefined;
    return [workflow.queue, workflow.partition, discriminator];
  };
  expect(partition("media.fileHardDelete")).toEqual([
    BACKGROUND_OPERATIONS_QUEUE,
    "organization",
    "fileId",
  ]);
  expect(partition("notifications.deliver")).toEqual([
    BACKGROUND_OPERATIONS_QUEUE,
    "project",
    "deliveryId",
  ]);
  // The ordering key joins the delivery and the provider installation.
  expect(partition("notifications.deliverProvider")).toEqual([
    BACKGROUND_OPERATIONS_QUEUE,
    "project",
    "orderingKey",
  ]);
  expect(backgroundOperationsQueue).toMatchObject({ partitionConcurrency: 1 });
});

it("registers and listens to bootstrap-owned shared queues once", () => {
  const previous = process.env.CONFIG_FILE;
  process.env.CONFIG_FILE = "zaytra.yml";
  clearConfigCache();
  try {
    const config = getConfig();
    const declarations = Object.keys(config.services).map(declaration);
    const runtime = config.runtimes[config.global.runtime]!;
    expect(sharedWorkflowQueues.map((queue) => queue.name).sort()).toEqual([
      "aggregate_mutations",
      "background_maintenance",
      "background_operations",
      "bulk_operations",
      "projection_updates",
    ]);
    expect(
      declarations
        .filter((service) => service.service !== "events")
        .every((service) => service.queues.length === 0),
    ).toBe(true);
    expect(declaration("events").queues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          name: "event_dispatch",
          globalConcurrency: 32,
          workerConcurrency: 32,
        }),
      ]),
    );
    expect(
      declaration("events").queues.find((q) => q.name === "event_dispatch"),
    ).not.toHaveProperty("partitionKeyStrategy");
    expect(declaration("events").queues).toEqual(
      expect.arrayContaining(
        ["event_delivery", "event_handler_attempts"].map((name) =>
          expect.objectContaining({
            name,
            globalConcurrency: 32,
            workerConcurrency: 32,
            partitionConcurrency: 1,
            partitionWorkerConcurrency: 1,
            partitionKeyStrategy: "workflow",
          }),
        ),
      ),
    );
    expect(
      Object.fromEntries(
        declaration("events")
          .workflows.filter((workflow) => workflow.name.startsWith("events."))
          .map((workflow) => [workflow.name, workflow]),
      ),
    ).toMatchObject({
      "events.dispatch": { queue: "event_dispatch" },
      "events.dispatchPage": { execution: "direct" },
      "events.dispatchFollowUp": { execution: "direct" },
      "events.settlePage": { execution: "direct" },
      "events.deliver": {
        queue: "event_delivery",
        partition: "event",
        partitionDiscriminatorPath: "orderingKey",
      },
      "events.deliverAttempt": {
        queue: "event_handler_attempts",
        partition: "event",
        partitionDiscriminatorPath: "orderingKey",
      },
    });

    const result = resolveRuntimeQueues(declarations, runtime);
    expect(result.queues).toHaveLength(6);
    expect(new Set(result.queues.map((queue) => queue.name)).size).toBe(6);
    expect(result.queues.filter((q) => q.name === AGGREGATE_MUTATIONS_QUEUE)).toEqual([
      expect.objectContaining({ partitionConcurrency: 1, partitionWorkerConcurrency: 1 }),
    ]);
    expect(result.listenQueues.filter((q) => q === AGGREGATE_MUTATIONS_QUEUE)).toHaveLength(1);
    expect(result.queues.filter((q) => q.name === BACKGROUND_OPERATIONS_QUEUE)).toEqual([
      expect.objectContaining({
        partitionConcurrency: 1,
        partitionWorkerConcurrency: 1,
        partitionKeyStrategy: "workflow",
      }),
    ]);
    expect(result.listenQueues.filter((q) => q === BACKGROUND_OPERATIONS_QUEUE)).toHaveLength(1);
    expect(result.queues.filter((q) => q.name === BACKGROUND_MAINTENANCE_QUEUE)).toEqual([
      expect.objectContaining({
        partitionConcurrency: 1,
        partitionWorkerConcurrency: 1,
        partitionKeyStrategy: "workflow",
      }),
    ]);
    expect(result.listenQueues.filter((q) => q === BACKGROUND_MAINTENANCE_QUEUE)).toHaveLength(1);
    for (const service of declarations) {
      expect(service.queues.some((q) => q.name.includes("aggregate_mutations"))).toBe(false);
      expect(service.queues.some((q) => q.name === BACKGROUND_OPERATIONS_QUEUE)).toBe(false);
      expect(service.queues.some((q) => q.name === BACKGROUND_MAINTENANCE_QUEUE)).toBe(false);
    }
    expect(resolveRuntimeQueues(declarations, { ...runtime, roles: ["api"] }).listenQueues).toEqual(
      [],
    );
    const deployment = yaml.load(
      readFileSync(resolve(root, "deploy/runtime/config.yaml"), "utf8"),
    ) as { runtimes: Record<string, unknown> };
    const deployed = {
      ...config,
      runtimes: Object.fromEntries(
        Object.entries(deployment.runtimes).map(([name, value]) => [
          name,
          RuntimeConfigSchema.parse(value),
        ]),
      ),
    };
    expect(() => validateRuntimeTopology(deployed)).not.toThrow();
    expect(() => validateServiceDeclarations(deployed, declarations)).not.toThrow();
    const apps = resolveWorkflowApplications(deployed, declarations);
    const routes = resolveWorkflowQueueApplications(deployed, declarations);
    const owners = resolveQueueApplications(deployed, declarations);
    for (const [workflow, queue] of [
      ["iam.applicationUpdate", "aggregate_mutations"],
      ["iam.applicationUserCreatedEvent", "background_operations"],
    ] as const) {
      expect([null, apps[workflow]]).toContain(owners[queue]);
      expect(routes[workflow]?.[queue]).toBe(apps[workflow]);
      const owner = Object.keys(deployed.runtimes).find(
        (name) => workflowApplicationName(deployed, name) === apps[workflow],
      )!;
      expect(resolveRuntimeQueues(declarations, deployed.runtimes[owner]!).listenQueues).toContain(
        queue,
      );
    }
    expect(resolveRuntimeQueues(declarations, deployed.runtimes.monolith!).listenQueues).toEqual(
      [],
    );
    expect(
      resolveRuntimeQueues(declarations, deployed.runtimes["aggregate-workers"]!).listenQueues,
    ).toEqual([AGGREGATE_MUTATIONS_QUEUE]);
    expect(
      resolveRuntimeQueues(
        declarations,
        deployed.runtimes["background-workers"]!,
      ).listenQueues.filter((queue) => queue === BACKGROUND_OPERATIONS_QUEUE),
    ).toEqual([BACKGROUND_OPERATIONS_QUEUE]);
    expect(
      resolveRuntimeQueues(
        declarations,
        deployed.runtimes["background-workers"]!,
      ).listenQueues.filter((queue) => queue === BACKGROUND_MAINTENANCE_QUEUE),
    ).toEqual([BACKGROUND_MAINTENANCE_QUEUE]);
    expect(
      resolveRuntimeQueues(declarations, deployed.runtimes.monolith!).listenQueues,
    ).not.toContain(AGGREGATE_MUTATIONS_QUEUE);
    expect(
      resolveRuntimeQueues(declarations, deployed.runtimes.monolith!).listenQueues,
    ).not.toContain(BACKGROUND_OPERATIONS_QUEUE);
    expect(
      resolveRuntimeQueues(declarations, deployed.runtimes.monolith!).listenQueues,
    ).not.toContain(BACKGROUND_MAINTENANCE_QUEUE);
  } finally {
    if (previous === undefined) {
      delete process.env.CONFIG_FILE;
    } else {
      process.env.CONFIG_FILE = previous;
    }
    clearConfigCache();
  }
});

it("retained executors preserve API execution but do not start old schedules", () => {
  const previous = process.env.ZAYTRA_RETAINED_EXECUTOR;
  try {
    process.env.ZAYTRA_RETAINED_EXECUTOR = "true";
    expect(serviceHasRole("iam", "api")).toBe(true);
    expect(serviceHasRole("iam", "scheduler")).toBe(false);
  } finally {
    if (previous === undefined) {
      delete process.env.ZAYTRA_RETAINED_EXECUTOR;
    } else {
      process.env.ZAYTRA_RETAINED_EXECUTOR = previous;
    }
  }
});

it("runtime credentials are stable and distinct across application owners", () => {
  const base = "stack-secret";
  const api = workflowConductorKey(base, "zaytra--monolith");
  expect(api).toBe(workflowConductorKey(base, "zaytra--monolith"));
  expect(api).not.toBe(workflowConductorKey(base, "zaytra--aggregate-workers"));
  expect(api).not.toBe(workflowConductorKey("rotated", "zaytra--monolith"));
});
