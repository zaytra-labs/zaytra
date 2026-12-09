import type { Metadata } from "next";
import { Theme } from "@/ui-kit/theme";
import { ApolloProvider } from "@/graphql/apollo-provider";
import { ubuntu, ubuntuMono } from "@/fonts/ubuntu";

import { createLayout, ClientLayoutResolver } from "@/registry";
import { modulesContext } from "@/registry/modules-context";
import { getModalStackDefinitions } from "@/domains/modals";
import { AdminIntlProvider } from "@/localization";
import { AgGridGlobalOptions } from "@/shared/components/ag-grid-loading-overlay";
import "./ag-grid-loading.css";
import "react-phone-number-input/style.css";
import { loadAdminRuntimeConfig } from "@/runtime-config/server";
import { AdminRuntimeConfigProvider } from "@/runtime-config/provider";
import {
  ADMIN_RUNTIME_CONFIG_ELEMENT_ID,
  serializeAdminRuntimeConfig,
} from "@/runtime-config/types";

// Client configuration is read from zaytra.yml per request rather than baked in at `next build`.
export const dynamic = "force-dynamic";

export function generateMetadata(): Metadata {
  const { branding } = loadAdminRuntimeConfig();
  return {
    title: { default: branding.productName, template: `%s · ${branding.productName}` },
    ...(branding.faviconUrl ? { icons: { icon: branding.faviconUrl } } : {}),
  };
}

const { sidebarItems, getModalStackItems } = createLayout({
  modulesContext,
  getModalStackItems: getModalStackDefinitions,
});

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const runtimeConfig = loadAdminRuntimeConfig();
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={`${ubuntu.variable} ${ubuntuMono.variable}`}
    >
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
          <ApolloProvider>
            <AdminIntlProvider>
              <Theme>
                <AgGridGlobalOptions />
                <ClientLayoutResolver
                  sidebarItems={sidebarItems}
                  getModalStackItems={getModalStackItems}
                >
                  {children}
                </ClientLayoutResolver>
              </Theme>
            </AdminIntlProvider>
          </ApolloProvider>
        </AdminRuntimeConfigProvider>
      </body>
    </html>
  );
}
