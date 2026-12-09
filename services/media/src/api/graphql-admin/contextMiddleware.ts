import {
  buildAdminContextMiddleware as buildMiddleware,
  type AdminContextClaims,
  type ContextProject,
  type ContextUser,
} from "@zaytra/request-context";
import { Kernel } from "../../kernel/Kernel.js";

// Module augmentation for Fastify
declare module "fastify" {
  interface FastifyRequest {
    project?: ContextProject;
    user: ContextUser;
    adminContext?: AdminContextClaims;
  }
}

/**
 * Build admin context middleware with async local storage support
 * Gets broker from Kernel singleton
 */
export function buildAdminContextMiddleware() {
  const kernel = Kernel.getInstance();
  return buildMiddleware(kernel.getServices().broker, {
    serviceName: "MEDIA",
    requireProject: false,
    requireAuth: false,
  });
}
