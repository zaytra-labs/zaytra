import type { FastifyReply, FastifyRequest } from "fastify";
import {
  buildAdminContextMiddleware as buildMiddleware,
  type AdminContextClaims,
} from "@zaytra/request-context";
import type { User } from "../../repositories/index.js";

declare module "fastify" {
  interface FastifyRequest {
    currentUser: {
      id: string;
      data: User | null;
      sessionId: string | null;
    };
    adminContext?: AdminContextClaims;
  }
}

/** Only a verified gateway signature can identify a caller. Anonymous operations stay anonymous. */
export function buildAdminContextMiddleware() {
  const middleware = buildMiddleware(undefined, {
    serviceName: "IAM",
    requireProject: false,
    requireAuth: false,
  });

  return async function adminContextMiddleware(request: FastifyRequest, reply: FastifyReply) {
    request.currentUser = { id: "", data: null, sessionId: null };

    await middleware(request, reply);
    if (reply.sent) {
      return;
    }

    if (request.adminContext) {
      request.currentUser = {
        id: request.adminContext.user.id,
        data: null,
        sessionId: request.adminContext.sessionId,
      };
    } else if (request.headers.authorization !== undefined) {
      return reply.code(401).send({
        data: null,
        errors: [{ message: "TOKEN_INVALID", extensions: { code: "TOKEN_INVALID" } }],
      });
    }
  };
}
