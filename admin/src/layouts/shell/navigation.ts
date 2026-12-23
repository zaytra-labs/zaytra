import { match } from "path-to-regexp";
import type { SidebarItem } from "@/registry/registry";
import type { ShellCrumb, ShellNavGroup, ShellNavItem } from "./types";

export interface NavGroupsOptions {
  pathname: string;
  /** Substitutes the current path parameters in a route pattern */
  resolvePath: (pattern: string) => string;
  formatLabel: (label: string) => string;
}

function isActive(item: SidebarItem, pathname: string): boolean {
  return [item.path, ...(item.activePaths ?? [])].some(
    (pattern) => !!pattern && !!match(pattern, { decode: decodeURIComponent })(pathname),
  );
}

/**
 * Sidebar groups from the registry's items. Pages of a domain form one group; a module with its
 * own pages is a separate group. A domain with such modules needs no heading of its own.
 */
export function createNavGroups(
  domains: readonly SidebarItem[],
  { pathname, resolvePath, formatLabel }: NavGroupsOptions,
): ShellNavGroup[] {
  const toItem = (item: SidebarItem): ShellNavItem[] =>
    item.path
      ? [
          {
            key: item.key,
            label: formatLabel(item.label),
            href: resolvePath(item.path),
            icon: item.icon,
            disabled: item.disabled,
            active: isActive(item, pathname),
          },
        ]
      : [];

  return domains
    .flatMap((domain): ShellNavGroup[] => {
      const modules = domain.children ?? [];
      const nested = modules.filter((module) => module.children?.length);
      return [
        {
          key: domain.key,
          label: nested.length ? undefined : formatLabel(domain.label),
          items: modules.filter((module) => !module.children?.length).flatMap(toItem),
        },
        ...nested.map((module) => ({
          key: module.key,
          label: formatLabel(module.label),
          items: (module.children ?? []).flatMap(toItem),
        })),
      ];
    })
    .filter((group) => group.items.length > 0);
}

/** Crumbs of the current sidebar item: its group and the item itself. */
export function navigationCrumbs(groups: readonly ShellNavGroup[]): ShellCrumb[] {
  for (const group of groups) {
    const item = group.items.find((candidate) => candidate.active);
    if (item) {
      return [
        ...(group.label ? [{ label: group.label }] : []),
        { label: item.label, href: item.href },
      ];
    }
  }
  return [];
}
