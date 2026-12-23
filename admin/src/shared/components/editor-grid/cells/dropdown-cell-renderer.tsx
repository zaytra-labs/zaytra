"use client";

import { useState, type ReactNode } from "react";
import { LuChevronDown as DownOutlined } from "react-icons/lu";
import type { ICellRendererParams } from "ag-grid-community";
import { Dash } from "./dash";
import { FormattedMessage } from "react-intl";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Text,
} from "zaytra/admin";

// ============================================================================
// Types
// ============================================================================

export interface DropdownOption {
  value: string;
  label: ReactNode;
}

export interface IDropdownCellRendererParams<TData = unknown> extends ICellRendererParams<TData> {
  /** Available options for the dropdown */
  options: DropdownOption[];
  /** Callback when value changes */
  onChange: (rowId: string, value: string) => void;
  /** Field name to get the current value from data */
  valueField: keyof TData;
  /** Optional function to determine if the dropdown should be shown */
  shouldRender?: (data: TData | undefined) => boolean;
}

// ============================================================================
// Component
// ============================================================================

export function DropdownCellRenderer<TData extends { id: string }>({
  data,
  options,
  onChange,
  valueField,
  shouldRender,
}: IDropdownCellRendererParams<TData>) {
  const [open, setOpen] = useState(false);

  // Check if we should render
  if (shouldRender && !shouldRender(data)) {
    return null;
  }

  if (!data) {
    return null;
  }

  const currentValue = data[valueField] as string | undefined;
  const displayLabel = options.find((opt) => opt.value === currentValue)?.label ?? currentValue;

  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger
        asChild
        // The menu opens on double click only: a single click selects the grid cell.
        onPointerDown={(event) => event.preventDefault()}
        onKeyDown={(event) => event.preventDefault()}
      >
        <div
          onDoubleClick={() => setOpen(true)}
          className="flex size-full items-center justify-between px-[11px]"
        >
          <span>{displayLabel ?? <Dash />}</span>
          <Text tone="disabled" className="text-[10px] leading-none">
            <DownOutlined />
          </Text>
        </div>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-(--radix-dropdown-menu-trigger-width)">
        {options.map((option) => (
          <DropdownMenuItem
            key={option.value}
            data-selected={option.value === currentValue || undefined}
            className="data-[selected]:bg-accent"
            onSelect={() => onChange(data.id, option.value)}
          >
            {option.label}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

// ============================================================================
// Prebuilt Options
// ============================================================================

export const YES_NO_OPTIONS: DropdownOption[] = [
  {
    value: "yes",
    label: <FormattedMessage id="admin.core.editorGrid.cells.dropdownCellRenderer.yes" />,
  },
  {
    value: "no",
    label: <FormattedMessage id="admin.core.editorGrid.cells.dropdownCellRenderer.no" />,
  },
];
