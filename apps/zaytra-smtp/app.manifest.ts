import { defineAppManifest } from "@zaytra/app-sdk";

export const smtpManifest = defineAppManifest({
  schemaVersion: 2,
  http: { public: false },
  code: "zaytra-smtp",
  version: "1.0.0",
  displayName: "Mailer",
  description: "Deliver project email through configurable SMTP provider connections.",
  icon: {
    url: "/app-icons/mailer.svg",
    alt: "Mailer",
  },
  lifecycle: {
    readinessAction: "readiness",
    checkReadinessAction: "checkReadiness",
    installWorkflow: "install",
    updateWorkflow: "update",
    suspendAction: "suspend",
    resumeAction: "resume",
    uninstallWorkflow: "uninstall",
    healthAction: "health",
  },
  permissions: [],
  capabilities: [
    {
      key: "notifications",
      routingMode: "broadcast",
      assignmentMode: "project",
      operations: {
        deliver: "deliver",
        getCapabilities: "getCapabilities",
      },
    },
  ],
  workflows: { install: {}, update: {}, uninstall: {} },
  graphql: { admin: true },
  secrets: { adminWritable: ["smtpPassword"] },
  // The UI is embedded in the shell (`admin/src/domains/apps/zaytra-smtp/register.ts`): modules and
  // modal ids match the local registration.
  admin: {
    displayName: "Mailer",
    description: "Deliver project email through configurable SMTP provider connections.",
    page: { module: "./Page", defaultPath: "connections" },
    modals: [
      { id: "smtp.connection.create", module: "./CreateSmtpConnectionModal" },
      { id: "smtp.disconnect", module: "./SmtpDisconnectModal" },
    ],
    requiredPermissions: [{ resource: "project.apps", action: "read" }],
  },
});
