import { AuthorizationError, type AuthProvider, type Authorizable } from "@zaytra/service-runtime";
import { getContext } from "../../context/index.js";
import type { ServiceContext } from "../../context/types.js";
import { adminUserErrors, type AdminUserError } from "./adminScriptSupport.js";

/** Project resource that guards notification settings, templates and staff recipients. */
export const NOTIFICATIONS_RESOURCE = "project.notifications";

export type NotificationsAccessAction = "read" | "write";

/**
 * Checks an action on notification settings of the current project and throws
 * `AuthorizationError` with the user error `FORBIDDEN` when it is denied. A grant of the project
 * role comes first; a grant of the organization role on the project resource (organization admin)
 * applies to every project of the organization, as in the project read access contract.
 */
export async function assertNotificationsAuthorized(
  provider: AuthProvider,
  context: ServiceContext,
  action: NotificationsAccessAction,
): Promise<void> {
  if (!(await notificationsAccessAllowed(provider, context, action))) {
    throw new AuthorizationError(
      [
        {
          message: `Access denied: ${NOTIFICATIONS_RESOURCE}:${action}`,
          field: null,
          code: "FORBIDDEN",
        },
      ],
      NOTIFICATIONS_RESOURCE,
      action,
    );
  }
}

async function notificationsAccessAllowed(
  provider: AuthProvider,
  context: ServiceContext,
  action: NotificationsAccessAction,
): Promise<boolean> {
  if (!context.hasUser) {
    return false;
  }
  for (const domain of [`project:${context.project.id}`, "org"]) {
    const allowed = await provider.authorize({
      subject: context.user.id,
      organizationId: context.project.organizationId,
      resource: NOTIFICATIONS_RESOURCE,
      action,
      domain,
    });
    if (allowed) {
      return true;
    }
  }
  return false;
}

/** The user errors of a denied request, or `null` when the action is allowed. */
export async function notificationsAccessErrors(
  provider: AuthProvider,
  context: ServiceContext,
  action: NotificationsAccessAction,
): Promise<AdminUserError[] | null> {
  try {
    await assertNotificationsAuthorized(provider, context, action);
    return null;
  } catch (error) {
    if (error instanceof AuthorizationError) {
      return adminUserErrors(error);
    }
    throw error;
  }
}

/**
 * Guards the `execute` method of a settings script: the check runs before the transaction, so a
 * denied call changes nothing, whichever entry point started the script. The script's
 * `handleError` turns the `AuthorizationError` into the user error `FORBIDDEN`.
 */
export function RequireNotificationsAccess(action: NotificationsAccessAction): MethodDecorator {
  return (_target, _propertyKey, descriptor: PropertyDescriptor) => {
    const execute = descriptor.value as (...args: unknown[]) => Promise<unknown>;
    descriptor.value = async function (this: Authorizable, ...args: unknown[]) {
      await assertNotificationsAuthorized(this.authProvider, getContext(), action);
      return execute.apply(this, args);
    };
    return descriptor;
  };
}
