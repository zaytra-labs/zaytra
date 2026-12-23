import { defineServiceOptions } from "zaytra/service";

export default defineServiceOptions({
  graphql: { admin: { requireProject: false } },
  contributions: {
    limits: [
      {
        key: "reports.exports",
        kind: "GATE",
        scope: "organization",
        checkedAt: "Creating an organization report",
        capabilityStatus: "AVAILABLE",
        default: { kind: "GATE", value: false },
      },
    ],
    rbac: {
      resources: {
        "org.reports": { displayName: "Reports", description: "Export organization reports" },
      },
      roleGrants: { organization: { admin: [{ resource: "org.reports", action: "write" }] } },
    },
  },
});
