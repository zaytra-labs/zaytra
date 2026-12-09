import type { ServiceDeclaration } from "@zaytra/service-config";
export const runtimeDeclaration: ServiceDeclaration = {
  service: "project",
  roles: ["api", "worker", "scheduler"],
  groups: ["mutations"],
  workflows: [
    {
      name: "project.fileReferencesCleanup",
      className: "FileReferencesCleanupWorkflow",
      execution: "direct",
      group: "api",
      policies: [],
    },
    {
      name: "project.projectUpdate",
      className: "ProjectUpdateWorkflow",
      group: "mutations",
      execution: "queued",
      queue: "aggregate_mutations",
      policies: [
        {
          resource: "project.profile",
          action: "write",
          organizationPath: "context.organizationId",
          projectPath: "projectId",
        },
      ],
      waitsFor: ["events.emit"],
    },
    {
      name: "project.projectDelete",
      className: "ProjectDeleteWorkflow",
      group: "mutations",
      execution: "queued",
      queue: "aggregate_mutations",
      policies: [
        {
          resource: "org.projects",
          action: "admin",
          organizationPath: "organizationId",
        },
      ],
      waitsFor: ["events.emit", "iam.projectAccessRemove"],
    },
    {
      name: "project.projectCreate",
      className: "ProjectCreateWorkflow",
      execution: "direct",
      group: "api",
      policies: [
        {
          resource: "org.projects",
          action: "write",
          organizationPath: "organizationId",
          subjectPath: "userId",
        },
      ],
      waitsFor: ["events.emit", "iam.projectAccessProvision", "iam.projectAccessRemove"],
    },
  ],
  queues: [],
  contributions: {
    auditedEvents: ["projectCreated", "projectDeleted", "projectUpdated"],
  },
};
