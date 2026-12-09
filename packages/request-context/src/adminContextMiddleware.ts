import type { FastifyReply, FastifyRequest } from "fastify";
import type { ContextProject, ContextUser } from "./types.js";
import {
  ADMIN_CONTEXT_HEADER,
  AdminContextVerifier,
  type AdminContextClaims,
} from "./adminAccessContext.js";

declare module "fastify" {
  interface FastifyRequest {
    project?: ContextProject;
    user: ContextUser;
    adminContext?: AdminContextClaims;
  }
}

export interface AdminContextMiddlewareOptions {
  /** Service name for logging */
  serviceName?: string;
  /** Whether x-project-name header is required (default: true) */
  requireProject?: boolean;
  /** Whether authorization header is required (default: true) */
  requireAuth?: boolean;
  /** Optional verifier override, primarily for isolated service configuration. */
  verifier?: AdminContextVerifier;
}

/**
 * Build admin context middleware using the short-lived JWS issued by the
 * Admin Gateway. No IAM or Project calls are made from the subgraph.
 */
export function buildAdminContextMiddleware(
  _legacyBroker?: unknown,
  options: AdminContextMiddlewareOptions = {},
) {
  const requireProject = options.requireProject ?? true;
  const requireAuth = options.requireAuth ?? true;
  const verifier = options.verifier ?? new AdminContextVerifier();

  return async function adminContextMiddleware(request: FastifyRequest, reply: FastifyReply) {
    const raw = request.headers[ADMIN_CONTEXT_HEADER];
    if (typeof raw !== "string" || !raw) {
      if (requireAuth) {
        return reply.status(401).send({
          data: null,
          errors: [
            {
              message: "Verified admin context is required",
              extensions: { code: "UNAUTHENTICATED" },
            },
          ],
        });
      }
      return;
    }

    try {
      const claims = verifier.verify(raw);
      if (requireProject && !claims.project) {
        return reply.status(400).send({
          data: null,
          errors: [
            {
              message: "Verified admin project context is required",
              extensions: { code: "BAD_REQUEST" },
            },
          ],
        });
      }
      request.adminContext = claims;
      request.user = claims.user;
      request.project = claims.project ?? undefined;
    } catch {
      return reply.status(401).send({
        data: null,
        errors: [
          {
            message: "Invalid admin context",
            extensions: { code: "UNAUTHENTICATED" },
          },
        ],
      });
    }
  };
}
