"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { LuBuilding2, LuCircleUserRound } from "react-icons/lu";
import { useIntl } from "react-intl";
import { AuthGuard, ProfileCompletionGuard } from "@/domains/auth";
import { Shell } from "@/layouts/shell";
import { IntlScopeBoundary } from "@/localization/scope-boundary";
import { BrandLogo } from "@/shared/components/brand-logo";
import { cn } from "zaytra/admin";
import { LocaleMenu, UserMenu } from "./components";

/** Layout of the pages outside a project: organizations and the account. */
export function WorkspaceLayout({ children }: { children: ReactNode }) {
  return (
    <IntlScopeBoundary scopes={["workspace", "auth"]}>
      <AuthGuard>
        <ProfileCompletionGuard>
          <WorkspaceShell>{children}</WorkspaceShell>
        </ProfileCompletionGuard>
      </AuthGuard>
    </IntlScopeBoundary>
  );
}

function WorkspaceShell({ children }: { children: ReactNode }) {
  const intl = useIntl();
  const pathname = usePathname() ?? "";
  const isAccount = pathname === "/profile";

  return (
    <Shell
      navigation={[
        {
          key: "workspace",
          items: [
            {
              key: "organizations",
              label: intl.formatMessage({
                id: "admin.navigation.workspace.organizations.organizations",
              }),
              href: "/workspace",
              icon: <LuBuilding2 />,
              active: !isAccount,
            },
            {
              key: "account",
              label: intl.formatMessage({ id: "admin.navigation.profile.account" }),
              href: "/profile",
              icon: <LuCircleUserRound />,
              active: isAccount,
            },
          ],
        },
      ]}
      navigationLabel={intl.formatMessage({ id: "admin.core.app.sidebar.navigation" })}
      renderHeader={({ collapsed }) => (
        <Link
          href="/workspace"
          aria-label={intl.formatMessage({
            id: "admin.navigation.workspace.organizations.organizations",
          })}
          className={cn(
            "flex h-12 flex-none items-center overflow-hidden outline-none focus-visible:ring-[3px] focus-visible:ring-sidebar-ring/50 focus-visible:ring-inset",
            collapsed ? "justify-center" : "px-4",
          )}
        >
          <BrandLogo size={20} noText={collapsed} />
        </Link>
      )}
      actions={<LocaleMenu />}
      userMenu={<UserMenu />}
      sidebarTestId="workspace-sidebar"
    >
      {children}
    </Shell>
  );
}
