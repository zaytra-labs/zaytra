"use client";

import { useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "zaytra/admin";
import { LuCheck as CheckOutlined } from "react-icons/lu";
import { FilterValueTrigger } from "./filter-value-tags";
import { FILTER_STOP_ATTRIBUTE, focusFilterStop } from "./filter-navigation";
import { filterStyles as styles } from "./styles";

export interface IFilterDropdownOption {
  key: string;
  label: ReactNode;
  /** Tag label of the selected value. */
  tagLabel: string;
}

export interface IFilterOptionsDropdownProps {
  options: IFilterDropdownOption[];
  /** Keys of the selected options. */
  value: string[];
  isMultiple: boolean;
  autoFocus?: boolean;
  "aria-label": string;
  /** Items after the options, for example switching to choosing an exact date. */
  extraItems?: { key: string; label: ReactNode; onClick: () => void }[];
  onChange: (keys: string[]) => void;
  /** A single choice was applied: focus moves to the filter search field. */
  onSubmit?: () => void;
}

/**
 * Choice from a list in the same container as relations: with no value, a field with `""`; with a value, tags
 * joined by `or`. Options open in a menu; with multiple selection, items have checkboxes and the menu stays
 * open.
 */
export function FilterOptionsDropdown({
  options,
  value,
  isMultiple,
  autoFocus,
  "aria-label": ariaLabel,
  extraItems = [],
  onChange,
  onSubmit,
}: IFilterOptionsDropdownProps) {
  const [open, setOpen] = useState(!!autoFocus);
  const triggerRef = useRef<HTMLSpanElement>(null);
  /** Escape in the menu: item focus disappears with the menu and returns to the value. */
  const focusTrigger = () =>
    requestAnimationFrame(() => {
      const stop = triggerRef.current?.querySelector<HTMLElement>(`[${FILTER_STOP_ATTRIBUTE}]`);
      if (stop) {
        focusFilterStop(stop, "end");
      }
    });
  const selected = new Set(value);
  const labels = options.flatMap((option) => (selected.has(option.key) ? [option.tagLabel] : []));

  const select = (key: string) => {
    const extra = extraItems.find((item) => item.key === key);
    if (extra) {
      setOpen(false);
      extra.onClick();
      return;
    }
    if (isMultiple) {
      onChange(selected.has(key) ? value.filter((item) => item !== key) : [...value, key]);
      return;
    }
    setOpen(false);
    onChange([key]);
    onSubmit?.();
  };

  return (
    <DropdownMenu open={open} onOpenChange={setOpen} modal={false}>
      <DropdownMenuTrigger
        asChild
        // The trigger toggles on click (mouse, or Enter/Space re-dispatched as a click by the value).
        onPointerDown={(event) => event.preventDefault()}
        onClick={() => setOpen((current) => !current)}
        onKeyDown={(event: KeyboardEvent) => {
          if (event.key === "ArrowDown") {
            event.preventDefault();
            setOpen(true);
          }
        }}
      >
        <span ref={triggerRef} className={styles.optionsTrigger}>
          <FilterValueTrigger labels={labels} aria-label={ariaLabel} />
        </span>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        className={styles.optionsMenu}
        onCloseAutoFocus={(event) => event.preventDefault()}
        onEscapeKeyDown={() => focusTrigger()}
      >
        {options.map((option) =>
          isMultiple ? (
            <DropdownMenuCheckboxItem
              key={option.key}
              checked={selected.has(option.key)}
              data-menu-id={option.key}
              onSelect={(event) => {
                // Multiple choice keeps the menu open.
                event.preventDefault();
                select(option.key);
              }}
            >
              {option.label}
            </DropdownMenuCheckboxItem>
          ) : (
            <DropdownMenuItem
              key={option.key}
              data-menu-id={option.key}
              data-selected={selected.has(option.key) || undefined}
              className="data-[selected]:bg-accent data-[selected]:font-medium"
              onSelect={() => select(option.key)}
            >
              <CheckOutlined className={selected.has(option.key) ? "visible" : "invisible"} />
              {option.label}
            </DropdownMenuItem>
          ),
        )}
        {extraItems.length > 0 ? <DropdownMenuSeparator /> : null}
        {extraItems.map((item) => (
          <DropdownMenuItem
            key={item.key}
            data-menu-id={item.key}
            onSelect={() => select(item.key)}
          >
            {item.label}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
