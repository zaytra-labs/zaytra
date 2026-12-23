import type { PlatformServiceDeclaration } from "@zaytra/service-config/platform";
declare module "@zaytra/graphql-global-id" {
  interface GlobalIdTypeRegistry {
    EntitlementProfile: true;
    EntitlementVersion: true;
    InstanceLimits: true;
    InstanceSettings: true;
    InstanceNotice: true;
    WorkflowRun: true;
    WorkflowExecutor: true;
  }
}
export const runtimeDeclaration: PlatformServiceDeclaration = {
  service: "operations",
  roles: ["api", "worker", "scheduler"],
  groups: ["mutations", "operations"],
  queues: [],
  workflows: [
    {
      name: "operations.dispatchAssignmentGlobal",
      className: "DispatchAssignmentGlobalWorkflow",
      commandRecovery: "identity",
      execution: "queued",
      queue: "background_operations",
      group: "operations",
      partition: "global",
      partitionDiscriminatorPath: "change.target",
      policies: [],
      serviceAccess: { callers: ["operations"], scope: "instance" },
      waitsFor: ["operations.applyEntitlements"],
    },
    {
      name: "operations.instanceCommand",
      className: "InstanceCommandWorkflow",
      execution: "queued",
      queue: "aggregate_mutations",
      group: "mutations",
      commandRecovery: "identity",
      policies: [],
      serviceAccess: { callers: ["operations"], scope: "instance" },
      waitsFor: ["events.emit"],
    },
    {
      name: "operations.applyEntitlements",
      className: "ApplyEntitlementsWorkflow",
      execution: "queued",
      queue: "aggregate_mutations",
      group: "mutations",
      commandRecovery: "identity",
      policies: [],
      serviceAccess: { callers: ["operations", "iam"], scope: "instance" },
      waitsFor: ["events.emit"],
    },
    {
      name: "operations.reconcileGlobal",
      className: "ReconcileGlobalWorkflow",
      execution: "queued",
      queue: "background_operations",
      group: "operations",
      partition: "global",
      waitsFor: ["events.emit"],
      policies: [],
      serviceAccess: { callers: ["operations"], scope: "instance" },
    },
  ],
  contributions: {
    instanceEvents: ["operations.policyChanged"],
    globalIdTypes: {
      EntitlementProfile: 1201,
      EntitlementVersion: 1202,
      InstanceLimits: 1203,
      InstanceSettings: 1204,
      InstanceNotice: 1205,
      WorkflowRun: 1206,
      WorkflowExecutor: 1207,
    },
    auditContracts: [
      {
        eventType: "operations.policyChanged",
        scope: "INSTANCE",
        privateOnly: true,
        commands: [
          "setInstanceLimits",
          "saveProfile",
          "publishProfile",
          "updateInstanceSettings",
          "setMaintenance",
          "scheduleInstanceNotice",
        ],
        targets: ["InstanceLimits", "EntitlementProfile", "InstanceSettings", "InstanceNotice"],
        visiblePaths: ["requireMfa"],
      },
      { eventType: "operations.entitlementsApplied", scope: "ORGANIZATION" },
    ],
  },
};
