import { authorizeAdminContext } from "@zaytra/request-context";
import {
  throwIfBrokerAuthorizeDenied,
  type AuthProvider as IAuthProvider,
  type AuthorizeParams,
  type BrokerAuthorizeResult,
  type ProtectedResourceAuthorizeParams,
} from "@zaytra/service-runtime";
import type { ProjectKernelServices } from "./types.js";
import { getContext } from "../context/index.js";

/**
 * Extended authorize params with project name support.
 */
export type ProjectAuthorizeParams = AuthorizeParams & {
  /** Project name (slug) - will be resolved to projectId via NameResolver */
  projectName?: string;
};

/**
 * Authorization provider for project service.
 *
 * Implements AuthProvider using the gateway-issued admin context.
 * Used by BaseScript and BaseResolver via composition (this.auth).
 * Gets kernel services from context automatically.
 *
 * @param userId - Optional user ID to check permissions for. If not provided, uses current user from context.
 */
export class AuthProvider implements IAuthProvider {
  private readonly overrideUserId?: string;

  constructor(userId?: string) {
    this.overrideUserId = userId;
  }

  private get services(): ProjectKernelServices {
    return getContext().kernel.getServices();
  }

  /**
   * User ID for authorization checks.
   * Uses override if provided, otherwise falls back to current user from context.
   */
  get subject(): string | null {
    return this.overrideUserId ?? getContext().user?.id ?? null;
  }

  /**
   * Authorization check bound to the selected project in the gateway JWT.
   */
  async authorize(params: ProjectAuthorizeParams): Promise<boolean> {
    const subject = params.subject ?? this.subject;
    if (!subject) {
      return false;
    }

    const context = getContext();
    let projectId: string | undefined;

    if (params.projectName) {
      if (context.adminContext?.project?.name !== params.projectName) {
        return false;
      }
      projectId = context.adminContext.project.id;
    }

    // Determine domain: explicit > resolved project > default org
    const domain = params.domain ?? (projectId ? `project:${projectId}` : "org");

    return authorizeAdminContext(context.adminContext, {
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
