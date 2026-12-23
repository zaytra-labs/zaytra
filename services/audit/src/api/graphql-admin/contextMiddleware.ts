import {
  buildAdminContextMiddleware as buildMiddleware,
  type AdminContextClaims,
  type ContextProject,
  type ContextUser,
} from "@zaytra/request-context";
import { Kernel } from "../../kernel/Kernel.js";

declare module "fastify" {
  interface FastifyRequest {
    project?: ContextProject;
    user: ContextUser;
    adminContext?: AdminContextClaims;
  }
}

export function buildAdminContextMiddleware() {
  return buildMiddleware(Kernel.getInstance().getServices().broker, {
    serviceName: "AUDIT",
    requireProject: false,
  });
}
