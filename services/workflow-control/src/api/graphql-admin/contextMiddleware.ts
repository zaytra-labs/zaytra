import {
  buildAdminContextMiddleware as buildMiddleware,
  type AdminContextClaims,
  type ContextProject,
  type ContextUser,
} from "@zaytra/request-context";
import type { ServiceBroker } from "@zaytra/service-runtime";

declare module "fastify" {
  interface FastifyRequest {
    project: ContextProject;
    user: ContextUser;
    adminContext?: AdminContextClaims;
  }
}

export function buildAdminContextMiddleware(broker: ServiceBroker) {
  return buildMiddleware(broker, { serviceName: "WORKFLOW_CONTROL" });
}
