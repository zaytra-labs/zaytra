import {
  AdminContextAuthorizer,
  type AdminAuthorizationContext,
  type AuthProvider,
  type AuthorizeParams,
  type ProtectedResourceAuthorizeParams,
} from "@zaytra/rbac";
import {
  throwIfBrokerAuthorizeDenied,
  type BrokerAuthorizeResult,
} from "./BrokerAuthorizeResult.js";

export interface AdminProviderContext {
  readonly adminContext?: AdminAuthorizationContext;
  readonly hasUser: boolean;
  readonly user: { readonly id: string };
  readonly hasProject?: boolean;
  readonly project: { readonly id: string; readonly organizationId: string };
}

/** Resolve ALS on each call. A provider can outlive a single request. */
export class AdminContextAuthProvider implements AuthProvider {
  constructor(
    private readonly context: () => AdminProviderContext,
    private readonly protectedCheck: (
      params: ProtectedResourceAuthorizeParams,
    ) => Promise<BrokerAuthorizeResult>,
    private readonly scope: "project" | "projectTenant" | "projectOrOrganization",
  ) {}

  get subject(): string | null {
    const context = this.context();
    return context.hasUser ? context.user.id : null;
  }

  async authorize(params: AuthorizeParams): Promise<boolean> {
    const context = this.context();
    const subject = params.subject ?? (context.hasUser ? context.user.id : null);
    if (!subject || !context.adminContext) {
      return false;
    }
    const domain =
      params.domain ??
      (this.scope === "projectOrOrganization" && !context.hasProject
        ? "org"
        : `project:${context.project.id}`);
    return new AdminContextAuthorizer(context.adminContext).authorize({
      ...params,
      subject,
      domain,
      organizationId:
        params.organizationId ??
        (this.scope === "projectTenant" ? context.project.organizationId : undefined),
    });
  }

  async authorizeProtectedResource(params: ProtectedResourceAuthorizeParams): Promise<boolean> {
    const result = await this.protectedCheck(params);
    throwIfBrokerAuthorizeDenied(result);
    return result.allowed;
  }
}
