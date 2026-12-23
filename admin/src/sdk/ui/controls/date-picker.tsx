"use client";

import { useState, type ReactNode, type KeyboardEventHandler } from "react";
import type { DateRange, Locale } from "react-day-picker";
import { LuCalendar, LuX } from "react-icons/lu";
import { useIntl } from "react-intl";

import { Calendar } from "../shadcn/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "../shadcn/popover";
import { cn } from "../shadcn/utils";

const triggerClass =
  "flex w-full min-w-0 items-center gap-2 rounded-md border border-input bg-transparent px-3 text-left text-sm shadow-xs transition-[color,box-shadow] outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-destructive/20 dark:bg-input/30";

interface DatePickerCommonProps {
  placeholder?: ReactNode;
  disabled?: boolean;
  invalid?: boolean;
  /** A clear button that resets the value */
  allowClear?: boolean;
  clearLabel?: string;
  size?: "sm" | "default";
  className?: string;
  id?: string;
  autoFocus?: boolean;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  onKeyDown?: KeyboardEventHandler<HTMLButtonElement>;
  /** Calendar locale (week start, month names) */
  locale?: Locale;
  /** Formats the selected date; defaults to the medium date of the current intl locale */
  formatDate?: (date: Date) => string;
  /** Trigger without border and shadow, for inline editors */
  borderless?: boolean;
  tabIndex?: number;
  "aria-label"?: string;
  "data-testid"?: string;
}

export interface DatePickerProps extends DatePickerCommonProps {
  value?: Date | null;
  onChange?: (value: Date | null) => void;
}

export interface DateRangePickerProps extends DatePickerCommonProps {
  value?: { from?: Date | null; to?: Date | null } | null;
  onChange?: (value: { from: Date; to: Date } | null) => void;
}

function useDateFormatter(formatDate?: (date: Date) => string) {
  const intl = useIntl();
  return formatDate ?? ((date: Date) => intl.formatDate(date, { dateStyle: "medium" }));
}

function Trigger({
  props,
  label,
  hasValue,
  onClear,
}: {
  props: DatePickerCommonProps;
  label: ReactNode;
  hasValue: boolean;
  onClear: () => void;
}) {
  return (
    <PopoverTrigger asChild disabled={props.disabled}>
      <button
        type="button"
        id={props.id}
        autoFocus={props.autoFocus}
        tabIndex={props.tabIndex}
        disabled={props.disabled}
        aria-invalid={props.invalid || undefined}
        aria-label={props["aria-label"]}
        data-testid={props["data-testid"]}
        onKeyDown={props.onKeyDown}
        className={cn(
          triggerClass,
          props.size === "sm" ? "h-8" : "h-9",
          props.borderless && "border-0 bg-transparent px-1 shadow-none focus-visible:ring-0",
          props.className,
        )}
      >
        <span className={cn("min-w-0 flex-1 truncate", !hasValue && "text-muted-foreground")}>
          {label}
        </span>
        {props.allowClear && hasValue && !props.disabled ? (
          <span
            role="button"
            tabIndex={-1}
            aria-label={props.clearLabel ?? "Clear"}
            className="shrink-0 text-muted-foreground opacity-60 hover:opacity-100"
            onPointerDown={(event) => {
              event.preventDefault();
              event.stopPropagation();
              onClear();
            }}
          >
            <LuX className="size-3.5" />
          </span>
        ) : (
          <LuCalendar className="size-4 shrink-0 text-muted-foreground" />
        )}
      </button>
    </PopoverTrigger>
  );
}

/** Years the calendar reaches ahead; by default its dropdowns stop at the end of this year. */
const YEARS_AHEAD = 10;

/** Single date field: a trigger with the formatted date and a calendar in a popover. */
export function DatePicker(props: DatePickerProps) {
  const { value, onChange, placeholder, locale, open: openProp, onOpenChange } = props;
  const format = useDateFormatter(props.formatDate);
  const [openState, setOpenState] = useState(false);
  const open = openProp ?? openState;
  const setOpen = (next: boolean) => {
    setOpenState(next);
    onOpenChange?.(next);
  };
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <Trigger
        props={props}
        label={value ? format(value) : placeholder}
        hasValue={Boolean(value)}
        onClear={() => onChange?.(null)}
      />
      <PopoverContent className="w-auto p-0" align="start">
        <Calendar
          mode="single"
          locale={locale}
          selected={value ?? undefined}
          defaultMonth={value ?? undefined}
          captionLayout="dropdown"
          endMonth={new Date(new Date().getFullYear() + YEARS_AHEAD, 11)}
          onSelect={(date) => {
            onChange?.(date ?? null);
            setOpen(false);
          }}
        />
      </PopoverContent>
    </Popover>
  );
}

/** Date range field: two months in a popover, the range is applied once both ends are picked. */
export function DateRangePicker(props: DateRangePickerProps) {
  const { value, onChange, placeholder, locale, open: openProp, onOpenChange } = props;
  const format = useDateFormatter(props.formatDate);
  const [openState, setOpenState] = useState(false);
  const [draft, setDraft] = useState<DateRange | undefined>();
  const open = openProp ?? openState;
  const setOpen = (next: boolean) => {
    setOpenState(next);
    onOpenChange?.(next);
    setDraft(undefined);
  };
  const from = value?.from ?? undefined;
  const to = value?.to ?? undefined;
  const label = from && to ? `${format(from)} – ${format(to)}` : placeholder;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <Trigger
        props={props}
        label={label}
        hasValue={Boolean(from && to)}
        onClear={() => onChange?.(null)}
      />
      <PopoverContent className="w-auto p-0" align="start">
        <Calendar
          mode="range"
          locale={locale}
          numberOfMonths={2}
          defaultMonth={from}
          selected={draft ?? (from || to ? { from, to } : undefined)}
          onSelect={(range) => {
            setDraft(range);
            if (range?.from && range.to && range.from.getTime() !== range.to.getTime()) {
              onChange?.({ from: range.from, to: range.to });
              setOpen(false);
            }
          }}
        />
      </PopoverContent>
    </Popover>
  );
}
