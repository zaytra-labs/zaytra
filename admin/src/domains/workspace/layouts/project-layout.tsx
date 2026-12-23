"use client";

import type { ReactNode } from "react";
import { usePathname } from "next/navigation";
import { useIntl } from "react-intl";
import { ExtensionsHostProvider } from "@/domains/apps";
import {
  mergeDynamicSidebarItems,
  useDynamicSidebarStore,
} from "@/domains/apps/runtime/dynamic-sidebar-store";
import { AuthGuard, ProfileCompletionGuard } from "@/domains/auth";
import { useProject } from "@/domains/workspace";
import { createNavGroups, Shell } from "@/layouts/shell";
import { formatAdminMessage } from "@/localization";
import { IntlScopeBoundary } from "@/localization/scope-boundary";
import { SidebarRuntimeProviders, usePathParams, useSidebarItems } from "@/registry";
import { LocaleMenu, ProjectMenu, UserMenu } from "./components";
import { ProjectProvider } from "./project-provider";

interface ProjectLayoutProps {
  children?: ReactNode;
}

/** Domain layout of every project page: access, the selected project, its Apps and the shell. */
export function ProjectLayout({ children }: ProjectLayoutProps) {
  return (
    <IntlScopeBoundary scopes={["workspace", "auth", "apps"]}>
      <AuthGuard>
        <ProfileCompletionGuard>
          <ProjectProvider>
            <ExtensionsHostProvider>
              <SidebarRuntimeProviders />
              <ProjectShell>{children}</ProjectShell>
            </ExtensionsHostProvider>
          </ProjectProvider>
        </ProfileCompletionGuard>
      </AuthGuard>
    </IntlScopeBoundary>
  );
}

function ProjectShell({ children }: ProjectLayoutProps) {
  const intl = useIntl();
  const pathname = usePathname() ?? "";
  const { resolvePath } = usePathParams();
  const project = useProject();
  const staticItems = useSidebarItems();
  const appItems = useDynamicSidebarStore((state) => state.childrenByParentKey);
  const navigation = createNavGroups(mergeDynamicSidebarItems(staticItems, appItems), {
    pathname,
    resolvePath,
    formatLabel: (label) => formatAdminMessage(intl, label),
  });

  return (
    <Shell
      navigation={navigation}
      navigationLabel={intl.formatMessage({ id: "admin.core.app.sidebar.navigation" })}
      renderHeader={({ collapsed }) => <ProjectMenu isCollapsed={collapsed} />}
      rootCrumb={project ? { label: project.displayName } : undefined}
      actions={<LocaleMenu />}
      userMenu={<UserMenu />}
      sidebarTestId="app-sidebar"
    >
      {children}
    </Shell>
  );
}
