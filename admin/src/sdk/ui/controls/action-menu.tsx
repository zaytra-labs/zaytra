"use client";

import type { MouseEvent, ReactNode } from "react";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "../shadcn/dropdown-menu";
import { cn } from "../shadcn/utils";

export interface ActionMenuClickInfo {
  key: string;
  domEvent: MouseEvent<HTMLElement> | Event;
}

export interface ActionMenuActionItem {
  type?: "item";
  key: string;
  label: ReactNode;
  icon?: ReactNode;
  /** Trailing content: a shortcut or a hint */
  extra?: ReactNode;
  danger?: boolean;
  disabled?: boolean;
  /** Nested items render a submenu */
  children?: ActionMenuItem[];
  onClick?: (info: ActionMenuClickInfo) => void;
  className?: string;
  title?: string;
  "data-testid"?: string;
}

export interface ActionMenuDivider {
  type: "divider";
  key?: string;
}

export interface ActionMenuGroup {
  type: "group";
  key?: string;
  label?: ReactNode;
  children?: ActionMenuItem[];
}

export type ActionMenuItem =
  ActionMenuActionItem | ActionMenuDivider | ActionMenuGroup | null | false;

export interface ActionMenuProps {
  items: readonly ActionMenuItem[];
  /** Called for every item click after the item's own `onClick` */
  onClick?: (info: ActionMenuClickInfo) => void;
  /** The trigger element; it receives the open state and the keyboard handling */
  children: ReactNode;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  disabled?: boolean;
  align?: "start" | "center" | "end";
  side?: "top" | "right" | "bottom" | "left";
  contentClassName?: string;
  /** Extra content under the items (a footer or a custom panel) */
  footer?: ReactNode;
  modal?: boolean;
  "data-testid"?: string;
}

function renderItems(
  items: readonly ActionMenuItem[],
  onClick?: ActionMenuProps["onClick"],
): ReactNode[] {
  return items.map((item, index) => {
    if (!item) {
      return null;
    }
    if (item.type === "divider") {
      return <DropdownMenuSeparator key={item.key ?? `divider-${index}`} />;
    }
    if (item.type === "group") {
      return (
        <DropdownMenuGroup key={item.key ?? `group-${index}`}>
          {item.label ? (
            <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">
              {item.label}
            </DropdownMenuLabel>
          ) : null}
          {renderItems(item.children ?? [], onClick)}
        </DropdownMenuGroup>
      );
    }
    if (item.children?.length) {
      return (
        <DropdownMenuSub key={item.key}>
          <DropdownMenuSubTrigger disabled={item.disabled} data-testid={item["data-testid"]}>
            {item.icon}
            {item.label}
          </DropdownMenuSubTrigger>
          <DropdownMenuSubContent>{renderItems(item.children, onClick)}</DropdownMenuSubContent>
        </DropdownMenuSub>
      );
    }
    return (
      <DropdownMenuItem
        key={item.key}
        variant={item.danger ? "destructive" : "default"}
        disabled={item.disabled}
        title={item.title}
        className={item.className}
        data-testid={item["data-testid"]}
        data-menu-id={item.key}
        onSelect={(event) => {
          const info = { key: item.key, domEvent: event };
          item.onClick?.(info);
          onClick?.(info);
        }}
      >
        {item.icon}
        <span className="min-w-0 flex-1 truncate">{item.label}</span>
        {item.extra ? (
          <span className="ml-auto pl-3 text-xs text-muted-foreground">{item.extra}</span>
        ) : null}
      </DropdownMenuItem>
    );
  });
}

/**
 * Dropdown menu of actions described by data: items, dividers, groups and submenus. The trigger
 * is the single child element.
 */
export function ActionMenu({
  items,
  onClick,
  children,
  open,
  onOpenChange,
  disabled,
  align = "start",
  side = "bottom",
  contentClassName,
  footer,
  modal = false,
  "data-testid": testId,
}: ActionMenuProps) {
  return (
    <DropdownMenu open={open} onOpenChange={onOpenChange} modal={modal}>
      <DropdownMenuTrigger asChild disabled={disabled}>
        {children}
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align={align}
        side={side}
        className={cn("min-w-40", contentClassName)}
        data-testid={testId}
      >
        {renderItems(items, onClick)}
        {footer}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
