"use client";

import type { ReactNode } from "react";
import { ToggleGroup as ToggleGroupPrimitive } from "radix-ui";

import { cn } from "../shadcn/utils";

export interface SegmentedOption<T extends string> {
  value: T;
  label: ReactNode;
  icon?: ReactNode;
  disabled?: boolean;
  title?: string;
  "data-testid"?: string;
}

export interface SegmentedControlProps<T extends string> {
  options: readonly SegmentedOption<T>[];
  value?: T;
  onChange?: (value: T) => void;
  /** Stretches the control and its segments to the container width */
  block?: boolean;
  size?: "sm" | "default";
  disabled?: boolean;
  className?: string;
  name?: string;
  "aria-label"?: string;
  "data-testid"?: string;
}

/** Single choice among a few short options on a shared track (segmented control). */
export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  block = false,
  size = "default",
  disabled,
  className,
  "aria-label": ariaLabel,
  "data-testid": testId,
}: SegmentedControlProps<T>) {
  return (
    <ToggleGroupPrimitive.Root
      type="single"
      value={value ?? ""}
      disabled={disabled}
      aria-label={ariaLabel}
      data-testid={testId}
      onValueChange={(next) => {
        // A segmented control always keeps one value selected.
        if (next) {
          onChange?.(next as T);
        }
      }}
      className={cn(
        "inline-flex items-center gap-0.5 rounded-lg bg-muted p-[3px] text-muted-foreground",
        block && "flex w-full",
        size === "sm" ? "h-8" : "h-9",
        className,
      )}
    >
      {options.map((option) => (
        <ToggleGroupPrimitive.Item
          key={option.value}
          value={option.value}
          disabled={option.disabled}
          title={option.title}
          aria-label={typeof option.label === "string" ? option.label : option.title}
          data-testid={option["data-testid"]}
          className={cn(
            "inline-flex h-full min-w-0 items-center justify-center gap-1.5 rounded-md px-3 font-medium whitespace-nowrap transition-[color,box-shadow] outline-none",
            "hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50",
            "data-[state=on]:bg-background data-[state=on]:text-foreground data-[state=on]:shadow-sm dark:data-[state=on]:bg-input/30",
            "[&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
            size === "sm" ? "px-2 text-xs" : "text-sm",
            block && "flex-1",
          )}
        >
          {option.icon}
          {option.label !== undefined && option.label !== null ? (
            <span className="truncate">{option.label}</span>
          ) : null}
        </ToggleGroupPrimitive.Item>
      ))}
    </ToggleGroupPrimitive.Root>
  );
}
