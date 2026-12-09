import { authorizeAdminContext } from "@zaytra/request-context";
import {
  throwIfBrokerAuthorizeDenied,
  type AuthProvider as AuthProviderContract,
  type AuthorizeParams,
  type BrokerAuthorizeResult,
  type ProtectedResourceAuthorizeParams,
} from "@zaytra/service-runtime";
import { getContext } from "../context/index.js";

export class AuthProvider implements AuthProviderContract {
  get subject(): string | null {
    const context = getContext();
    return context.hasUser ? context.user.id : null;
  }

  async authorize(params: AuthorizeParams): Promise<boolean> {
    const context = getContext();
    const subject = params.subject ?? this.subject;
    if (!subject) return false;
    return authorizeAdminContext(context.adminContext, {
      subject,
      organizationId: params.organizationId ?? context.project.organizationId,
      organizationName: params.organizationName,
      resource: params.resource,
      action: params.action,
      domain: params.domain ?? `project:${context.project.id}`,
    });
  }

  async authorizeProtectedResource(params: ProtectedResourceAuthorizeParams): Promise<boolean> {
    const result = (await getContext().broker.call(
      "iam.authorizeProtectedResource",
      params,
    )) as BrokerAuthorizeResult;
    throwIfBrokerAuthorizeDenied(result);
    return result.allowed;
  }
}
