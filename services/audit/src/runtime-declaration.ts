import type { ServiceDeclaration } from "@zaytra/service-config";

declare module "@zaytra/rbac" {
  interface RbacResourceRegistry {
    "org.audit": true;
    "project.audit": true;
    "project.comments": true;
  }
}

export const runtimeDeclaration: ServiceDeclaration = {
  service: "audit",
  roles: ["api", "worker", "scheduler"],
  contributions: {
    rbac: {
      resources: {
        "org.audit": {
          displayName: "Organization audit",
          description: "Organization change history",
        },
        "project.comments": { displayName: "Comments", description: "Activity log comments" },
        "project.audit": { displayName: "Audit", description: "Project audit trail" },
      },
      roleGrants: {
        organization: { admin: [{ resource: "org.audit", action: "read" }] },
        project: {
          manager: [
            { resource: "project.audit", action: "read" },
            { resource: "project.comments", action: "write" },
          ],
          admin: [
            { resource: "project.audit", action: "admin" },
            { resource: "project.comments", action: "admin" },
          ],
        },
      },
    },
  },
  groups: [],
  workflows: [],
  queues: [],
};
