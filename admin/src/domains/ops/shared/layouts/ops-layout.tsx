/**
 * @e2eScope Ops access
 * @e2e UI-oprd — Send account pages to the Admin and explain an unknown address
 */
"use client";

import type { ReactNode } from "react";
import { useIntl } from "react-intl";
import { cn, Text } from "zaytra/admin";
import { Shell } from "@/layouts/shell";
import { useAdminRuntimeConfig } from "@/runtime-config/provider";
import { BrandLogo } from "@/shared/components/brand-logo";
import { OperatorExtensionsProvider } from "../extensions/operator-extensions";
import { OpsSessionBoundary } from "../session/ops-session-boundary";
import { OpsUserMenu } from "./ops-user-menu";
import { useOpsNavigation } from "./use-ops-navigation";

const messages = {
  navigation: { id: "admin.ops.shell.navigation", defaultMessage: "Ops navigation" },
  console: { id: "admin.ops.shell.consoleName", defaultMessage: "{product} Ops" },
};

/** Domain layout of every Ops console page. */
export function OpsLayout({ children }: { children?: ReactNode }) {
  return (
    <OpsSessionBoundary>
      <OperatorExtensionsProvider>
        <OpsShell>{children}</OpsShell>
      </OperatorExtensionsProvider>
    </OpsSessionBoundary>
  );
}

function OpsShell({ children }: { children?: ReactNode }) {
  const intl = useIntl();
  const { branding, environment } = useAdminRuntimeConfig();
  const navigation = useOpsNavigation();

  return (
    <Shell
      navigation={navigation}
      navigationLabel={intl.formatMessage(messages.navigation)}
      renderHeader={({ collapsed }) => (
        <div
          className={cn(
            "flex h-16 flex-none items-center gap-2 overflow-hidden",
            collapsed ? "justify-center" : "px-4",
          )}
        >
          <BrandLogo size={28} noText />
          {collapsed ? null : (
            <div className="flex min-w-0 flex-col">
              <Text strong truncate>
                {intl.formatMessage(messages.console, { product: branding.productName })}
              </Text>
              <Text tone="secondary" truncate className="text-xs">
                {environment}
              </Text>
            </div>
          )}
        </div>
      )}
      userMenu={<OpsUserMenu />}
      sidebarTestId="ops-sidebar"
    >
      {children}
    </Shell>
  );
}
