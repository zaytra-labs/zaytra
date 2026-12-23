import type { ReactNode } from "react";

export interface ShellNavItem {
  key: string;
  label: string;
  href: string;
  icon?: ReactNode;
  active?: boolean;
  disabled?: boolean;
}

export interface ShellNavGroup {
  key: string;
  /** Without a label the group has no heading */
  label?: string;
  items: ShellNavItem[];
}

export interface ShellCrumb {
  label: string;
  /** The last crumb is the current page and is never a link */
  href?: string;
}
