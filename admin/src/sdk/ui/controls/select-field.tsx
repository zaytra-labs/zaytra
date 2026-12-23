"use client";

import { useMemo, useState, type CSSProperties, type ReactNode, type Ref } from "react";
import { LuCheck, LuChevronDown, LuX } from "react-icons/lu";

import { Badge } from "../shadcn/badge";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "../shadcn/command";
import { Popover, PopoverContent, PopoverTrigger } from "../shadcn/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../shadcn/select";
import { Spinner } from "../shadcn/spinner";
import { cn } from "../shadcn/utils";

export type SelectFieldValue = string | number | boolean;

export interface SelectFieldOption<V extends SelectFieldValue = string> {
  value: V;
  label: ReactNode;
  /** Text matched by the search; defaults to the label when it is a string */
  searchText?: string;
  disabled?: boolean;
  "data-testid"?: string;
}

interface SelectFieldCommonProps<V extends SelectFieldValue> {
  options: readonly SelectFieldOption<V>[];
  placeholder?: ReactNode;
  disabled?: boolean;
  loading?: boolean;
  /** Error state of the field */
  invalid?: boolean;
  size?: "sm" | "default";
  className?: string;
  style?: CSSProperties;
  contentClassName?: string;
  id?: string;
  /** Form field name (react-hook-form `field`) */
  name?: string;
  ref?: Ref<HTMLButtonElement>;
  /** Search box in the list */
  showSearch?: boolean;
  searchPlaceholder?: string;
  emptyText?: ReactNode;
  clearLabel?: string;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  onBlur?: () => void;
  "aria-label"?: string;
  "aria-required"?: boolean | "true" | "false";
  "aria-describedby"?: string;
  "data-testid"?: string;
}

export interface SingleSelectFieldProps<
  V extends SelectFieldValue,
> extends SelectFieldCommonProps<V> {
  multiple?: false;
  value?: V | null;
  onChange?: (value: V) => void;
  allowClear?: false;
}

export interface ClearableSelectFieldProps<
  V extends SelectFieldValue,
> extends SelectFieldCommonProps<V> {
  multiple?: false;
  value?: V | null;
  onChange?: (value: V | undefined) => void;
  /** A clear button that resets the value to `undefined` */
  allowClear: true;
}

export interface MultiSelectFieldProps<
  V extends SelectFieldValue,
> extends SelectFieldCommonProps<V> {
  multiple: true;
  value?: readonly V[];
  onChange?: (value: V[]) => void;
  /** Free values typed by the user are added (tags); requires string values */
  creatable?: boolean;
  /** Chips shown in the trigger before "+N"; `responsive` shows all of them wrapped */
  maxTagCount?: number | "responsive";
  allowClear?: boolean;
}

export type SelectFieldProps<V extends SelectFieldValue> =
  SingleSelectFieldProps<V> | ClearableSelectFieldProps<V> | MultiSelectFieldProps<V>;

const optionText = (option: SelectFieldOption<SelectFieldValue>) =>
  option.searchText ?? (typeof option.label === "string" ? option.label : String(option.value));

const triggerClass =
  "flex w-full min-w-0 items-center justify-between gap-2 rounded-md border border-input bg-transparent px-3 text-sm shadow-xs transition-[color,box-shadow] outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-destructive/20 dark:bg-input/30";

/**
 * Select of options described by data. A plain single select is a Radix select; search, clearing
 * and multiple values use a searchable combobox (Popover + Command).
 */
export function SelectField<V extends SelectFieldValue = string>(
  props: MultiSelectFieldProps<V>,
): React.JSX.Element;
export function SelectField<V extends SelectFieldValue = string>(
  props: ClearableSelectFieldProps<V>,
): React.JSX.Element;
export function SelectField<V extends SelectFieldValue = string>(
  props: SingleSelectFieldProps<V>,
): React.JSX.Element;
export function SelectField<V extends SelectFieldValue = string>(
  props: SelectFieldProps<V>,
): React.JSX.Element {
  const needsCombobox = props.multiple || props.showSearch || props.allowClear;
  if (!needsCombobox) {
    return <PlainSelect {...(props as SingleSelectFieldProps<V>)} />;
  }
  return <ComboboxSelect {...props} />;
}

function PlainSelect<V extends SelectFieldValue>({
  options,
  value,
  onChange,
  placeholder,
  disabled,
  loading,
  invalid,
  size = "default",
  className,
  style,
  contentClassName,
  id,
  name,
  ref,
  open,
  onOpenChange,
  onBlur,
  "data-testid": testId,
  ...rest
}: SingleSelectFieldProps<V>) {
  const aria = {
    "aria-label": rest["aria-label"],
    "aria-required": rest["aria-required"],
    "aria-describedby": rest["aria-describedby"],
  };
  const index = options.findIndex((option) => option.value === value);
  return (
    <Select
      value={index >= 0 ? String(index) : ""}
      onValueChange={(next) => {
        const option = options[Number(next)];
        if (option) {
          onChange?.(option.value);
        }
      }}
      disabled={disabled}
      name={name}
      open={open}
      onOpenChange={(next) => {
        onOpenChange?.(next);
        if (!next) {
          onBlur?.();
        }
      }}
    >
      <SelectTrigger
        ref={ref}
        id={id}
        size={size}
        style={style}
        aria-invalid={invalid || undefined}
        data-testid={testId}
        className={cn("w-full min-w-0", className)}
        {...aria}
      >
        <SelectValue placeholder={placeholder} />
        {loading ? <Spinner className="size-3.5 text-muted-foreground" /> : null}
      </SelectTrigger>
      <SelectContent className={contentClassName}>
        {options.map((option, optionIndex) => (
          <SelectItem
            key={String(option.value)}
            value={String(optionIndex)}
            disabled={option.disabled}
            data-testid={option["data-testid"]}
          >
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function ComboboxSelect<V extends SelectFieldValue>(props: SelectFieldProps<V>) {
  const {
    options,
    placeholder,
    disabled,
    loading,
    invalid,
    size = "default",
    className,
    style,
    contentClassName,
    id,
    ref,
    showSearch,
    searchPlaceholder,
    emptyText,
    clearLabel = "Clear",
    open: openProp,
    onOpenChange,
    onBlur,
    "data-testid": testId,
    "aria-label": ariaLabel,
    "aria-required": ariaRequired,
    "aria-describedby": ariaDescribedBy,
  } = props;
  const [openState, setOpenState] = useState(false);
  const [search, setSearch] = useState("");
  const open = openProp ?? openState;
  const setOpen = (next: boolean) => {
    setOpenState(next);
    onOpenChange?.(next);
    if (!next) {
      setSearch("");
      onBlur?.();
    }
  };

  const selected: V[] = props.multiple
    ? [...(props.value ?? [])]
    : props.value === undefined || props.value === null
      ? []
      : [props.value];
  const byValue = useMemo(
    () => new Map(options.map((option) => [option.value, option])),
    [options],
  );
  const creatable = props.multiple && props.creatable;
  const trimmed = search.trim();
  const canCreate =
    creatable &&
    trimmed !== "" &&
    !options.some((option) => optionText(option).toLowerCase() === trimmed.toLowerCase()) &&
    !selected.includes(trimmed as V);

  const toggle = (value: V) => {
    if (props.multiple) {
      const next = selected.includes(value)
        ? selected.filter((item) => item !== value)
        : [...selected, value];
      props.onChange?.(next);
    } else {
      (props.onChange as ((value: V) => void) | undefined)?.(value);
      setOpen(false);
    }
  };
  const clear = () => {
    if (props.multiple) {
      props.onChange?.([]);
    } else if (props.allowClear) {
      (props as ClearableSelectFieldProps<V>).onChange?.(undefined);
    }
  };

  const maxTagCount =
    props.multiple && typeof props.maxTagCount === "number" ? props.maxTagCount : undefined;
  const visible = maxTagCount === undefined ? selected : selected.slice(0, maxTagCount);
  const hidden = selected.length - visible.length;
  const showClear = props.allowClear && selected.length > 0 && !disabled;
  const extraOptions: SelectFieldOption<V>[] = creatable
    ? selected
        .filter((value) => !byValue.has(value))
        .map((value) => ({ value, label: String(value) }))
    : [];

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild disabled={disabled}>
        <button
          ref={ref}
          type="button"
          id={id}
          style={style}
          role="combobox"
          aria-expanded={open}
          aria-invalid={invalid || undefined}
          aria-label={ariaLabel}
          aria-required={ariaRequired}
          aria-describedby={ariaDescribedBy}
          data-testid={testId}
          disabled={disabled}
          className={cn(
            triggerClass,
            size === "sm" ? "min-h-8" : "min-h-9",
            props.multiple ? "py-1" : "py-2",
            className,
          )}
        >
          <span className="flex min-w-0 flex-1 flex-wrap items-center gap-1 text-left">
            {selected.length === 0 ? (
              <span className="truncate text-muted-foreground">{placeholder}</span>
            ) : props.multiple ? (
              <>
                {visible.map((value) => (
                  <Badge key={String(value)} variant="secondary" className="max-w-full gap-1 pr-1">
                    <span className="truncate">{byValue.get(value)?.label ?? String(value)}</span>
                    {!disabled ? (
                      <span
                        role="button"
                        tabIndex={-1}
                        aria-label={clearLabel}
                        className="rounded-sm opacity-60 hover:opacity-100"
                        onPointerDown={(event) => {
                          event.preventDefault();
                          event.stopPropagation();
                          toggle(value);
                        }}
                      >
                        <LuX className="size-3" />
                      </span>
                    ) : null}
                  </Badge>
                ))}
                {hidden > 0 ? <Badge variant="outline">+{hidden}</Badge> : null}
              </>
            ) : (
              <span className="truncate">
                {byValue.get(selected[0]!)?.label ?? String(selected[0])}
              </span>
            )}
          </span>
          {loading ? <Spinner className="size-3.5 shrink-0 text-muted-foreground" /> : null}
          {showClear ? (
            <span
              role="button"
              tabIndex={-1}
              aria-label={clearLabel}
              className="shrink-0 rounded-sm text-muted-foreground opacity-60 hover:opacity-100"
              onPointerDown={(event) => {
                event.preventDefault();
                event.stopPropagation();
                clear();
              }}
            >
              <LuX className="size-3.5" />
            </span>
          ) : (
            <LuChevronDown className="size-4 shrink-0 opacity-50" />
          )}
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        className={cn("w-(--radix-popover-trigger-width) min-w-44 p-0", contentClassName)}
      >
        <Command
          filter={(itemValue, query) =>
            itemValue.toLowerCase().includes(query.toLowerCase()) ? 1 : 0
          }
        >
          {showSearch || creatable ? (
            <CommandInput
              placeholder={searchPlaceholder}
              value={search}
              onValueChange={setSearch}
              onKeyDown={(event) => {
                if (event.key === "Enter" && canCreate) {
                  event.preventDefault();
                  toggle(trimmed as V);
                  setSearch("");
                }
              }}
            />
          ) : null}
          <CommandList>
            <CommandEmpty>{emptyText ?? "—"}</CommandEmpty>
            <CommandGroup>
              {canCreate ? (
                <CommandItem
                  value={`__create__${trimmed}`}
                  onSelect={() => {
                    toggle(trimmed as V);
                    setSearch("");
                  }}
                >
                  <span className="truncate">{trimmed}</span>
                </CommandItem>
              ) : null}
              {[...options, ...extraOptions].map((option) => {
                const isSelected = selected.includes(option.value);
                return (
                  <CommandItem
                    key={String(option.value)}
                    value={`${optionText(option)}__${String(option.value)}`}
                    disabled={option.disabled}
                    data-testid={option["data-testid"]}
                    data-checked={isSelected || undefined}
                    onSelect={() => toggle(option.value)}
                  >
                    <span className="min-w-0 flex-1 truncate">{option.label}</span>
                    <LuCheck
                      className={cn("ml-auto size-4", isSelected ? "opacity-100" : "opacity-0")}
                    />
                  </CommandItem>
                );
              })}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
