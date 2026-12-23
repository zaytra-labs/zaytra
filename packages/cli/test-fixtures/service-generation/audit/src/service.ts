export default {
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
  queues: [],
  roles: ["api", "worker", "scheduler"],
};
