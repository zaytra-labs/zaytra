"use client";

import { createContext, useContext, type ReactNode } from "react";
import type {
  AdminGraphqlApi,
  AdminModalApi,
  AdminNavigationApi,
  AdminNotificationsApi,
  AdminSurfaceContext,
  AdminSdk,
} from "./contracts";

/**
 * SDK of a module mounted by the shell. `zaytra/admin` is a shared singleton, so the context is one and
 * the same object in the shell and in all remotes.
 */
const AdminSdkContext = createContext<AdminSdk | null>(null);

/** The shell wraps each page, modal and slot of a module in its SDK provider. */
export function AdminSdkProvider({ sdk, children }: { sdk: AdminSdk; children: ReactNode }) {
  return <AdminSdkContext.Provider value={sdk}>{children}</AdminSdkContext.Provider>;
}

/** SDK of the current module. Outside a component mounted by the shell, this is an error. */
export function useAdminSdk(): AdminSdk {
  const sdk = useContext(AdminSdkContext);
  if (!sdk) {
    throw new Error("useAdminSdk() is available only inside an admin module mounted by the shell");
  }
  return sdk;
}

/** The verified surface on which the module is mounted. */
export function useAdminContext(): AdminSurfaceContext {
  return useAdminSdk().context;
}

export function useProjectContext() {
  const context = useAdminContext();
  if (context.scope !== "project") {
    throw Error("A project extension is required");
  }
  return context;
}

export function useOrganizationContext() {
  const context = useAdminContext();
  if (context.scope !== "organization") {
    throw Error("A workspace slot is required");
  }
  return context;
}

export function useOperatorContext() {
  const context = useAdminContext();
  if (context.scope !== "operator") {
    throw Error("An operator slot is required");
  }
  return context;
}

/** Scopes granted to the App installation, and a check for a single scope. */
export function useGrantedScopes(): {
  scopes: readonly string[];
  has: (scope: string) => boolean;
} {
  const { grantedScopes } = useAdminContext();
  return { scopes: grantedScopes, has: (scope) => grantedScopes.includes(scope) };
}

export function useAdminModals(): AdminModalApi {
  return useAdminSdk().modals;
}

export function useAdminNavigation(): AdminNavigationApi {
  return useAdminSdk().navigation;
}

export function useAdminGraphql(): AdminGraphqlApi {
  return useAdminSdk().graphql;
}

export function useAdminNotifications(): AdminNotificationsApi {
  return useAdminSdk().notifications;
}
