import { authorizeAdminContext } from "@zaytra/request-context";
import {
  throwIfBrokerAuthorizeDenied,
  type AuthProvider as IAuthProvider,
  type AuthorizeParams,
  type BrokerAuthorizeResult,
  type ProtectedResourceAuthorizeParams,
} from "@zaytra/service-runtime";
import type { MediaKernelServices } from "./types.js";
import { getContext } from "../context/index.js";

/**
 * Authorization provider for media service.
 *
 * Implements AuthProvider interface.
 * Validates authorization against gateway-issued admin claims.
 * Used by MediaType via composition (this.authProvider).
 * Gets kernel services from context automatically.
 */
export class AuthProvider implements IAuthProvider {
  private get services(): MediaKernelServices {
    return getContext().kernel.getServices();
  }

  /**
   * Current subject (user ID) for authorization checks.
   * Falls back to current user from context.
   */
  get subject(): string | null {
    return getContext().user?.id ?? null;
  }

  /**
   * Authorization check.
   *
   * Uses the verified admin context stored in the request context.
   * Uses project context from ServiceContext for domain resolution.
   */
  async authorize(params: AuthorizeParams): Promise<boolean> {
    const subject = params.subject ?? this.subject;
    if (!subject) {
      return false;
    }

    const ctx = getContext();

    // Determine domain: explicit > project from context > default org
    const domain = params.domain ?? (ctx.hasProject ? `project:${ctx.project.id}` : "org");

    return authorizeAdminContext(ctx.adminContext, {
      subject,
      organizationId: params.organizationId,
      organizationName: params.organizationName,
      resource: params.resource,
      action: params.action,
      domain,
    });
  }

  async authorizeProtectedResource(params: ProtectedResourceAuthorizeParams): Promise<boolean> {
    const result = (await this.services.broker.call(
      "iam.authorizeProtectedResource",
      params,
    )) as BrokerAuthorizeResult;
    throwIfBrokerAuthorizeDenied(result);
    return result.allowed;
  }
}
