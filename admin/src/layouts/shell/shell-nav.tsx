/**
 * @e2eScope Navigation
 * @e2e UI-shnv — Open every section from the menu, the navigation and the breadcrumbs
 */
"use client";

import Link from "next/link";
import { cn, Tooltip, TooltipContent, TooltipTrigger } from "zaytra/admin";
import type { ShellNavGroup, ShellNavItem } from "./types";

const styles = {
  nav: "flex min-h-0 flex-1 flex-col overflow-y-auto pb-2 [scrollbar-width:none]",
  group: "flex flex-col gap-1 p-2",
  groupLabel: "flex h-8 items-center truncate px-2 text-xs font-medium text-sidebar-foreground/70",
  item: [
    "flex h-8 w-full min-w-0 items-center gap-2 rounded-md px-2 text-left text-sm text-sidebar-foreground outline-none transition-colors",
    "hover:bg-sidebar-accent/60 focus-visible:ring-[3px] focus-visible:ring-sidebar-ring/50 [&_svg]:shrink-0",
  ].join(" "),
  itemActive:
    "bg-sidebar-accent font-medium text-sidebar-accent-foreground hover:bg-sidebar-accent",
  itemDisabled: "pointer-events-none opacity-50",
  itemCollapsed: "justify-center px-0",
  icon: "flex size-4 shrink-0 items-center justify-center text-base leading-none",
};

function NavLink({
  item,
  collapsed,
  onNavigate,
}: {
  item: ShellNavItem;
  collapsed: boolean;
  onNavigate?: () => void;
}) {
  const link = (
    <Link
      href={item.href}
      aria-current={item.active ? "page" : undefined}
      aria-disabled={item.disabled || undefined}
      aria-label={collapsed ? item.label : undefined}
      tabIndex={item.disabled ? -1 : undefined}
      data-menu-id={item.key}
      className={cn(
        styles.item,
        item.active && styles.itemActive,
        item.disabled && styles.itemDisabled,
        collapsed && styles.itemCollapsed,
      )}
      onClick={onNavigate}
    >
      {item.icon ? (
        <span aria-hidden className={styles.icon}>
          {item.icon}
        </span>
      ) : null}
      {collapsed ? (
        // An item without an icon stays recognizable in the narrow sidebar.
        item.icon ? null : (
          <span aria-hidden>{item.label.slice(0, 1).toUpperCase()}</span>
        )
      ) : (
        <span className="min-w-0 flex-1 truncate">{item.label}</span>
      )}
    </Link>
  );
  return collapsed ? (
    <Tooltip>
      <TooltipTrigger asChild>{link}</TooltipTrigger>
      <TooltipContent side="right">{item.label}</TooltipContent>
    </Tooltip>
  ) : (
    link
  );
}

export function ShellNav({
  groups,
  label,
  collapsed = false,
  onNavigate,
}: {
  groups: readonly ShellNavGroup[];
  label: string;
  collapsed?: boolean;
  onNavigate?: () => void;
}) {
  return (
    <nav aria-label={label} className={styles.nav}>
      {groups.map((group) => (
        <div key={group.key} role="group" aria-label={group.label} className={styles.group}>
          {group.label && !collapsed ? (
            <div aria-hidden className={styles.groupLabel}>
              {group.label}
            </div>
          ) : null}
          {group.items.map((item) => (
            <NavLink key={item.key} item={item} collapsed={collapsed} onNavigate={onNavigate} />
          ))}
        </div>
      ))}
    </nav>
  );
}
