/**
 * @e2eScope Navigation
 * @e2e UI-shsb — Keep the sidebar collapsed with the names of its items
 */
"use client";

import { useState, type ReactNode } from "react";
import { LuPanelLeft } from "react-icons/lu";
import { useIntl } from "react-intl";
import { Button, cn, Separator, Sheet, SheetContent, SheetTitle } from "zaytra/admin";
import { navigationCrumbs } from "./navigation";
import { RefreshButton } from "./refresh-button";
import { ShellBreadcrumbs } from "./shell-breadcrumbs";
import { ShellNav } from "./shell-nav";
import { useShellStore } from "./shell-store";
import { ThemeMenu } from "./theme-menu";
import type { ShellCrumb, ShellNavGroup } from "./types";
import { PageCrumbsProvider, usePageCrumbs } from "./use-breadcrumbs";

const styles = {
  root: "flex min-h-screen bg-background text-foreground",
  // Sticky and not fixed: an installation notice above the shell stays visible.
  sidebar:
    "sticky top-0 hidden h-screen flex-none self-start p-2 transition-[width] duration-200 ease-linear md:block",
  sidebarExpanded: "w-64",
  sidebarCollapsed: "w-16",
  panel:
    "flex h-full min-h-0 flex-col overflow-hidden rounded-lg border border-sidebar-border bg-sidebar text-sidebar-foreground shadow-xs",
  sheet: "w-72 gap-0 bg-sidebar p-0 text-sidebar-foreground sm:max-w-72",
  main: "relative box-border flex min-h-screen min-w-0 flex-1 flex-col",
  header: "flex h-12 flex-none items-center gap-2 px-4",
  separator: "mx-1 h-4 data-[orientation=vertical]:h-4",
  actions: "ml-auto flex flex-none items-center gap-1",
};

export interface ShellProps {
  children: ReactNode;
  navigation: readonly ShellNavGroup[];
  /** Accessible name of the navigation */
  navigationLabel: string;
  /** Top of the sidebar: the logo or the project menu */
  renderHeader: (state: { collapsed: boolean }) => ReactNode;
  /** Crumb above the navigation, for example the project */
  rootCrumb?: ShellCrumb;
  /** Controls of the header before the theme menu, for example the language */
  actions?: ReactNode;
  /** Account menu on the right edge of the header */
  userMenu: ReactNode;
  sidebarTestId?: string;
}

/**
 * Frame of every signed-in page: the sidebar, the header with breadcrumbs and the content. A
 * console passes its navigation, logo and menus; the frame knows nothing about domains.
 */
export function Shell(props: ShellProps) {
  return (
    <PageCrumbsProvider>
      <ShellFrame {...props} />
    </PageCrumbsProvider>
  );
}

function ShellFrame({
  children,
  navigation,
  navigationLabel,
  renderHeader,
  rootCrumb,
  actions,
  userMenu,
  sidebarTestId,
}: ShellProps) {
  const intl = useIntl();
  const { collapsed, toggleCollapsed } = useShellStore();
  const [menuOpen, setMenuOpen] = useState(false);
  const pageCrumbs = usePageCrumbs();
  const crumbs = [
    ...(rootCrumb ? [rootCrumb] : []),
    ...navigationCrumbs(navigation),
    ...pageCrumbs,
  ];

  return (
    <div className={styles.root}>
      <aside
        className={cn(styles.sidebar, collapsed ? styles.sidebarCollapsed : styles.sidebarExpanded)}
        data-collapsed={collapsed || undefined}
        data-testid={sidebarTestId}
      >
        <div className={styles.panel}>
          {renderHeader({ collapsed })}
          <ShellNav groups={navigation} label={navigationLabel} collapsed={collapsed} />
        </div>
      </aside>
      <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
        <SheetContent
          side="left"
          className={styles.sheet}
          aria-describedby={undefined}
          showCloseButton={false}
        >
          <SheetTitle className="sr-only">{navigationLabel}</SheetTitle>
          {renderHeader({ collapsed: false })}
          <ShellNav
            groups={navigation}
            label={navigationLabel}
            onNavigate={() => setMenuOpen(false)}
          />
        </SheetContent>
      </Sheet>
      <div className={styles.main}>
        <header className={styles.header}>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            className="md:hidden"
            aria-label={intl.formatMessage({ id: "admin.core.shell.openMenu" })}
            aria-expanded={menuOpen}
            data-testid="open-sidebar-button"
            onClick={() => setMenuOpen(true)}
          >
            <LuPanelLeft />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            className="hidden md:inline-flex"
            aria-label={intl.formatMessage({
              id: collapsed
                ? "admin.core.app.sidebar.toggleButton.expandSidebar"
                : "admin.core.app.sidebar.toggleButton.collapseSidebar",
            })}
            aria-expanded={!collapsed}
            data-testid={collapsed ? "expand-sidebar-button" : "collapse-sidebar-button"}
            onClick={toggleCollapsed}
          >
            <LuPanelLeft />
          </Button>
          <Separator orientation="vertical" className={styles.separator} />
          <ShellBreadcrumbs crumbs={crumbs} />
          <div className={styles.actions}>
            {actions}
            <ThemeMenu />
            <RefreshButton />
            {userMenu}
          </div>
        </header>
        <main className="flex min-w-0 flex-1 flex-col">{children}</main>
      </div>
    </div>
  );
}
