"use client";

import { useState, type ReactNode } from "react";
import { ApolloProvider } from "@apollo/client/react";
import { AdminLocaleContext, IntlScopeBoundary } from "@/localization/scope-boundary";
import { useAdminRuntimeConfig } from "@/runtime-config/provider";
import { Theme } from "@/ui-kit/theme";
import { AdminAuthProvider } from "@/domains/auth/components/auth-provider";
import { makeOpsClient } from "./client/ops-apollo-client";
import { OperatorSessionProvider } from "./session/operator-session";

/**
 * Root providers of the Ops surface, in place of the tenant Apollo client, `SessionProvider` and
 * `AdminIntlProvider`. There is no tenant instance to choose a locale from, so the console is in
 * English; module scopes still come from the registry.
 */
export function OpsSurfaceProviders({ children }: { children: ReactNode }) {
  const { graphql } = useAdminRuntimeConfig();
  const [client] = useState(() => makeOpsClient(graphql.endpoint));
  return (
    <ApolloProvider client={client}>
      <OperatorSessionProvider>
        <AdminLocaleContext.Provider value="en">
          <IntlScopeBoundary scopes={["auth"]}>
            <Theme>
              {/* The Admin sign-in form: the host selects the Ops client, which offers sign-in only. */}
              <AdminAuthProvider home="/organizations">{children}</AdminAuthProvider>
            </Theme>
          </IntlScopeBoundary>
        </AdminLocaleContext.Provider>
      </OperatorSessionProvider>
    </ApolloProvider>
  );
}
