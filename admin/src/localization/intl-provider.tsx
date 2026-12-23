/**
 * @e2eScope Access
 * @e2e UI-mntn — Show the maintenance banner and return the organizations afterwards
 */
"use client";

import { TenantInstanceContext } from "./tenant-instance";
import { gql } from "@apollo/client";
import { useQuery } from "@apollo/client/react";
import type { ApiTenantInstance } from "@/graphql/types";
import { useDeferredValue, useEffect, type ReactNode } from "react";
import { useCurrentUser } from "@/domains/auth";
import { resolveLocale } from "./locale-resolution";
import { AdminLocaleContext, IntlScopeBoundary } from "./scope-boundary";

const TENANT_INSTANCE_QUERY = gql`
  query TenantInstance {
    tenantInstance {
      name
      defaultLocale
      registration
      maintenance
      banner
    }
  }
`;

export function AdminIntlProvider({ children }: { children: ReactNode }) {
  const { user } = useCurrentUser();
  const { data, previousData } = useQuery<{ tenantInstance: ApiTenantInstance | null }>(
    TENANT_INSTANCE_QUERY,
    {
      skip: !user,
      context: { withoutSelection: true },
      fetchPolicy: "no-cache",
      pollInterval: 30000,
      skipPollAttempt: () => document.visibilityState !== "visible",
    },
  );
  const instance = user && (data ?? previousData)?.tenantInstance;
  const { locale } = resolveLocale(user?.locale ?? instance?.defaultLocale ?? "en");
  const deferredLocale = useDeferredValue(locale);
  const { direction } = resolveLocale(deferredLocale);

  useEffect(() => {
    document.documentElement.lang = deferredLocale;
    document.documentElement.dir = direction;
  }, [deferredLocale, direction]);

  return (
    <AdminLocaleContext.Provider value={deferredLocale}>
      <IntlScopeBoundary scopes={["auth"]}>
        <TenantInstanceContext.Provider value={instance ?? null}>
          {instance?.maintenance && (
            <aside
              role="status"
              className="bg-warning/20 px-6 py-2.5 text-center text-sm wrap-anywhere text-foreground"
            >
              <strong>{instance.name}</strong> {instance.banner}
            </aside>
          )}
          {children}
        </TenantInstanceContext.Provider>
      </IntlScopeBoundary>
    </AdminLocaleContext.Provider>
  );
}
