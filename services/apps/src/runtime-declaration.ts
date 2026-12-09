import type { ServiceDeclaration } from "@zaytra/service-config";
/**
 * Platform workflows of the Apps service. Workflows of Apps are derived from their manifests by
 * `runtime.ts`, so this pure catalog never lists an App.
 */
export const runtimeDeclaration: ServiceDeclaration = {
  service: "apps",
  roles: ["api", "worker", "scheduler"],
  groups: ["mutations", "operations"],
  workflows: [
    {
      name: "apps.secretRevoke",
      className: "AppSecretRevokeWorkflow",
      execution: "direct",
      group: "api" as const,
      idempotencyStrategy: "workflow",
      policies: [],
    },
    {
      name: "apps.appEndpointRepairAttempt",
      className: "AppEndpointRepairAttemptWorkflow",
      execution: "queued",
      group: "mutations",
      queue: "aggregate_mutations",
      idempotencyStrategy: "workflow",
      policies: [],
      waitsFor: ["apps.appEndpointChanged"],
    },
    ...["Changed", "Repair"].map((name) => ({
      name: `apps.appEndpoint${name}`,
      className: `AppEndpoint${name}Workflow`,
      execution: "direct" as const,
      group: "api" as const,
      idempotencyStrategy: "workflow" as const,
      policies: [],
      waitsFor: name === "Repair" ? ["apps.appEndpointRepairAttempt"] : [],
    })),
    {
      name: "apps.appInstallationCreate",
      className: "AppInstallationCreateWorkflow",
      execution: "direct",
      group: "api" as const,
      policies: [
        {
          resource: "project.apps",
          action: "write",
          organizationPath: "context.organizationId",
          projectPath: "context.projectId",
        },
      ],
      waitsFor: ["events.emit", "apps.appEndpointChanged"],
    },
    {
      name: "apps.appInstallationLifecycle",
      waitsFor: ["events.emit", "apps.appEndpointChanged"],
      className: "AppInstallationLifecycleWorkflow",
      group: "operations",
      execution: "queued",
      queue: "background_operations",
      partition: "project",
      policies: [
        {
          resource: "project.apps",
          action: "write",
          organizationPath: "organizationId",
          projectPath: "projectId",
          actionRule: "installation",
        },
      ],
    },
    {
      name: "apps.appInstallationUpdate",
      className: "AppInstallationUpdateWorkflow",
      group: "mutations",
      execution: "queued",
      queue: "aggregate_mutations",
      policies: [
        {
          resource: "project.apps",
          action: "write",
          actionRule: "installation-update",
          organizationPath: "context.organizationId",
          projectPath: "context.projectId",
        },
      ],
      waitsFor: ["events.emit", "apps.appEndpointChanged"],
    },
    {
      name: "apps.appInstallationDelete",
      className: "AppInstallationDeleteWorkflow",
      group: "mutations",
      execution: "queued",
      queue: "aggregate_mutations",
      policies: [
        {
          resource: "project.apps",
          action: "admin",
          organizationPath: "context.organizationId",
          projectPath: "context.projectId",
        },
      ],
      waitsFor: ["apps.appInstallationLifecycle", "events.emit"],
    },
  ],
  queues: [],
  contributions: {
    auditedEvents: ["appInstallationCreated", "appInstallationDeleted", "appInstallationUpdated"],
  },
};
