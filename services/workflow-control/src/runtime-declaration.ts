import type { ServiceDeclaration } from "@zaytra/service-config";

export const runtimeDeclaration: ServiceDeclaration = {
  service: "workflow-control",
  roles: ["api", "worker", "scheduler"],
  groups: [],
  workflows: [],
  queues: [],
  migrations: { database: "workflows" },
};
