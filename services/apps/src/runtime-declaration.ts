import type { PlatformServiceDeclaration as ServiceDeclaration } from "@zaytra/service-config/platform";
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
      authorization: "tenant",
      serviceAccess: { effect: true, callers: ["apps"], scope: "project" },
      className: "AppSecretRevokeWorkflow",
      waitsFor: ["events.emit"],
      execution: "direct",
      group: "api" as const,
      idempotencyStrategy: "workflow",
      policies: [],
    },
    {
      name: "apps.appEndpointRepairAttempt",
      authorization: "tenant",
      serviceAccess: { effect: true, callers: ["apps"], scope: "project" },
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
      authorization: "tenant" as const,
      serviceAccess: { effect: true as const, callers: ["apps"], scope: "project" as const },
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
      commandRecovery: "identity",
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
    auditContracts: [
      {
        eventType: "appInstallationCreated",
        scope: "PROJECT",
        commands: ["appInstallationCreate"],
        targets: ["AppInstallation"],
        visiblePaths: ["appCode", "status"],
      },
      {
        eventType: "appInstallationUpdated",
        scope: "PROJECT",
        commands: ["appInstallationUpdate"],
        targets: ["AppInstallation"],
        visiblePaths: ["appCode", "status"],
      },
      {
        eventType: "appInstallationDeleted",
        scope: "PROJECT",
        commands: ["appInstallationDelete"],
        targets: ["AppInstallation"],
        visiblePaths: ["appCode", "status"],
      },
      {
        eventType: "installationSecretRevoked",
        scope: "PROJECT",
        commands: ["secretRevoke"],
        targets: ["AppInstallation"],
        visiblePaths: [],
        privateOnly: true,
      },
    ],
  },
};
