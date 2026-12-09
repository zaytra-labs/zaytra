import type { ServiceDeclaration } from "@zaytra/service-config";
export const runtimeDeclaration: ServiceDeclaration = {
  service: "test",
  roles: ["api", "worker", "scheduler"],
  groups: [],
  workflows: [],
  queues: [],
};
