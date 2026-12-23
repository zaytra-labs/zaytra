"use client";

import type { ReactNode } from "react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "zaytra/admin";

export interface ItemTab {
  key: string;
  label: ReactNode;
  icon?: ReactNode;
  children?: ReactNode;
  disabled?: boolean;
}

export interface ItemTabsProps {
  items: readonly ItemTab[];
  /** Controlled active tab; uncontrolled starts with the first one */
  activeKey?: string;
  onChange?: (key: string) => void;
  className?: string;
  listClassName?: string;
}

/** Tabs described by data: a tab list and the panel of the active tab. */
export function ItemTabs({ items, activeKey, onChange, className, listClassName }: ItemTabsProps) {
  return (
    <Tabs
      className={className}
      value={activeKey}
      defaultValue={activeKey === undefined ? items[0]?.key : undefined}
      onValueChange={onChange}
    >
      <TabsList className={listClassName}>
        {items.map((item) => (
          <TabsTrigger key={item.key} value={item.key} disabled={item.disabled}>
            {item.icon}
            {item.label}
          </TabsTrigger>
        ))}
      </TabsList>
      {items.map((item) => (
        <TabsContent key={item.key} value={item.key}>
          {item.children}
        </TabsContent>
      ))}
    </Tabs>
  );
}
