"use client";

import { useDeferredValue, useEffect, type ReactNode } from "react";
import { useCurrentUser } from "@/domains/auth";
import { resolveLocale } from "./locale-resolution";
import { AdminLocaleContext, IntlScopeBoundary } from "./scope-boundary";

export function AdminIntlProvider({ children }: { children: ReactNode }) {
  const { user } = useCurrentUser();
  const { locale } = resolveLocale(user?.locale ?? "en");
  const deferredLocale = useDeferredValue(locale);
  const { direction } = resolveLocale(deferredLocale);

  useEffect(() => {
    document.documentElement.lang = deferredLocale;
    document.documentElement.dir = direction;
  }, [deferredLocale, direction]);

  return (
    <AdminLocaleContext.Provider value={deferredLocale}>
      <IntlScopeBoundary scopes={[]}>{children}</IntlScopeBoundary>
    </AdminLocaleContext.Provider>
  );
}
