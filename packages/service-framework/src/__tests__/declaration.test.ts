import "reflect-metadata";
import { describe, expect, it } from "@jest/globals";
import { Policy, Workflow } from "@zaytra/service-runtime";
import { buildServiceDeclaration, workflowDeclarationOf } from "../declaration.js";
import { defineService } from "../definition.js";
import { emptyDeclaration, testConfig } from "./helpers.js";

class ExportWorkflow {
  @Workflow("demo.export", { queue: "demo-export", partition: "organization" })
  @Policy({ resource: "demo", action: "write", organizationPath: "context.organizationId" })
  @Policy({ resource: "demo", action: "read", projectPath: "context.projectId" })
  async run(): Promise<void> {}
}

class DirectWorkflow {
  @Workflow("ping")
  async run(): Promise<void> {}
}

class ClosureWorkflow {
  @Workflow("demo.closure")
  @Policy({ resource: "demo", action: "read", organizationId: () => "org-1" } as never)
  async run(): Promise<void> {}
}

const queues = [{ name: "demo-export", group: "demo-workers", concurrency: 1 }] as never;

describe("workflowDeclarationOf", () => {
  it("builds a queued declaration with data policies in source order", () => {
    expect(workflowDeclarationOf("demo", ExportWorkflow, () => "demo-workers")).toEqual({
      name: "demo.export",
      className: "ExportWorkflow",
      execution: "queued",
      group: "demo-workers",
      queue: "demo-export",
      partition: "organization",
      policies: [
        { resource: "demo", action: "write", organizationPath: "context.organizationId" },
        { resource: "demo", action: "read", projectPath: "context.projectId" },
      ],
    });
  });

  it("qualifies a short name and defaults to direct execution", () => {
    expect(workflowDeclarationOf("demo", DirectWorkflow, () => "unused")).toMatchObject({
      name: "demo.ping",
      execution: "direct",
      group: "api",
      policies: [],
    });
  });

  it("rejects a policy with closures", () => {
    expect(() => workflowDeclarationOf("demo", ClosureWorkflow, () => "unused")).toThrow(
      "Workflow demo.closure must declare @Policy with data paths",
    );
  });
});

describe("buildServiceDeclaration", () => {
  it("loads dynamic workflow declarations with the runtime configuration even with a static declaration", async () => {
    const staticDeclaration = emptyDeclaration("demo");
    const config = testConfig({ demo: { enabled: true } });
    let received: unknown;
    const definition = defineService({
      name: "demo",
      options: {},
      declaration: staticDeclaration,
      loadDynamicDeclaration: async () => ({
        default: ({ config }: { config: unknown }) => {
          received = config;
          return [workflowDeclarationOf("demo", DirectWorkflow, () => "unused")];
        },
      }),
    });
    const result = await buildServiceDeclaration(definition, config);
    expect(received).toBe(config);
    expect(result.workflows.map(({ name }) => name)).toEqual(["demo.ping"]);
    expect(staticDeclaration.workflows).toEqual([]);
    await expect(
      buildServiceDeclaration({ ...definition, declaration: result }, config),
    ).rejects.toThrow("Duplicate workflow declaration");
  });
  it("derives groups from queues and keeps contributions", async () => {
    const declaration = await buildServiceDeclaration(
      defineService({
        name: "demo",
        options: { queues, contributions: { auditedEvents: ["demo.created"] } },
        workflows: [{ name: "demo.export", load: async () => ExportWorkflow }],
      }),
    );
    expect(declaration).toMatchObject({
      service: "demo",
      roles: ["api", "worker", "scheduler"],
      groups: ["demo-workers"],
      queues,
      contributions: { auditedEvents: ["demo.created"] },
    });
    expect(declaration.workflows.map((workflow) => workflow.name)).toEqual(["demo.export"]);
  });

  it("rejects an entry whose class declares another workflow", async () => {
    await expect(
      buildServiceDeclaration(
        defineService({
          name: "demo",
          options: {},
          workflows: [{ name: "demo.other", load: async () => DirectWorkflow }],
        }),
      ),
    ).rejects.toThrow("Workflow entry demo.other loads demo.ping");
  });
});
