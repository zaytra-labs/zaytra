import { defineAppManifest } from "@zaytra/app-sdk";

export const testTwilioManifest = defineAppManifest({
  schemaVersion: 2,
  http: { public: false },
  code: "test-twilio",
  version: "1.0.0",
  displayName: "Twilio Test",
  description: "Deterministic in-memory SMS gateway for authentication tests.",
  icon: { url: "/app-icons/test-twilio.svg", alt: "Twilio Test" },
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
      operations: { deliver: "deliver", getCapabilities: "getCapabilities" },
    },
  ],
  workflows: { install: {}, update: {}, uninstall: {} },
  graphql: { admin: false },
  secrets: { adminWritable: [] },
});
