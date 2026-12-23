import type { Metadata } from "next";
import { Theme } from "@/ui-kit/theme";
import { SessionProvider } from "@/domains/auth/components/session-provider";
import { SessionBoundary } from "@/domains/auth/components/session-boundary";
import { AdminAuthProvider } from "@/domains/auth/components/auth-provider";
import { ApolloProvider } from "@/graphql/apollo-provider";
import { geist, geistMono } from "@/fonts/geist";
import "./globals.css";

import { createLayout, ClientLayoutResolver } from "@/registry";
import { modulesContext } from "@/registry/modules-context";
import { getModalStackDefinitions } from "@/domains/modals";
import { AdminIntlProvider } from "@/localization";
import { AgGridGlobalOptions } from "@/shared/components/ag-grid-loading-overlay";
import "./ag-grid-loading.css";
import "react-phone-number-input/style.css";
import { loadAdminRuntimeConfig } from "@/runtime-config/server";
import { requestSurface } from "@/server/hosts/surface";
import { OpsSurfaceProviders } from "@/domains/ops/shared/ops-providers";
import { AdminRuntimeConfigProvider } from "@/runtime-config/provider";
import {
  ADMIN_RUNTIME_CONFIG_ELEMENT_ID,
  serializeAdminRuntimeConfig,
} from "@/runtime-config/types";

// Client configuration is read from zaytra.yml per request rather than baked in at `next build`.
export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const surface = await requestSurface();
  const { branding } = loadAdminRuntimeConfig(surface);
  const product = surface === "ops" ? "Ops · " + branding.productName : branding.productName;
  return {
    title: { default: product, template: `%s · ${product}` },
    ...(branding.faviconUrl ? { icons: { icon: branding.faviconUrl } } : {}),
    ...(surface === "ops" ? { robots: { index: false, follow: false } } : {}),
  };
}

const { sidebarItemsFor, getModalStackItems } = createLayout({
  modulesContext,
  getModalStackItems: getModalStackDefinitions,
});

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const surface = await requestSurface();
  const runtimeConfig = loadAdminRuntimeConfig(surface);
  const layout = (
    <ClientLayoutResolver
      surface={surface}
      sidebarItems={sidebarItemsFor(surface)}
      getModalStackItems={getModalStackItems}
    >
      {children}
    </ClientLayoutResolver>
  );
  return (
    <html lang="en" suppressHydrationWarning className={`${geist.variable} ${geistMono.variable}`}>
      <head>
        {/* Read in instrumentation-client.ts before hydration and outside React (Apollo, remotes). */}
        <script
          id={ADMIN_RUNTIME_CONFIG_ELEMENT_ID}
          type="application/json"
          dangerouslySetInnerHTML={{ __html: serializeAdminRuntimeConfig(runtimeConfig) }}
        />
      </head>
      <body>
        <AdminRuntimeConfigProvider config={runtimeConfig}>
          {surface === "ops" ? (
            // The Ops host has its own client, session and locale; domain layouts guard the session.
            <OpsSurfaceProviders>{layout}</OpsSurfaceProviders>
          ) : (
            <ApolloProvider>
              <SessionProvider>
                <AdminIntlProvider>
                  <Theme>
                    <AdminAuthProvider>
                      <SessionBoundary>
                        <AgGridGlobalOptions />
                        {layout}
                      </SessionBoundary>
                    </AdminAuthProvider>
                  </Theme>
                </AdminIntlProvider>
              </SessionProvider>
            </ApolloProvider>
          )}
        </AdminRuntimeConfigProvider>
      </body>
    </html>
  );
}
