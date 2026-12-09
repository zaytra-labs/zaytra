"use client";

import { useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Checkbox, Dropdown } from "antd";
import { LuCheck as CheckOutlined } from "react-icons/lu";
import { FilterValueTrigger } from "./filter-value-tags";
import { FILTER_STOP_ATTRIBUTE, focusFilterStop } from "./filter-navigation";
import { useStyles } from "./styles";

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
  const { styles } = useStyles();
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
    <Dropdown
      trigger={["click"]}
      open={open}
      autoFocus
      onOpenChange={(next, { source }) => {
        // Selecting an item in a multiple-choice list does not close the menu.
        if (source === "trigger" || !isMultiple) {
          setOpen(next);
        }
      }}
      menu={{
        className: styles.optionsMenu,
        selectedKeys: isMultiple ? [] : value,
        items: [
          ...options.map((option) => ({
            key: option.key,
            icon: isMultiple ? (
              <Checkbox checked={selected.has(option.key)} tabIndex={-1} />
            ) : (
              <CheckOutlined
                style={{ visibility: selected.has(option.key) ? "visible" : "hidden" }}
              />
            ),
            label: option.label,
          })),
          ...extraItems.map((item) => ({ key: item.key, label: item.label })),
        ],
        onClick: ({ key }) => select(key),
        onKeyDown: (event) => {
          if (event.key === "Escape") {
            setOpen(false);
            focusTrigger();
          }
        },
      }}
    >
      <span
        ref={triggerRef}
        className={styles.optionsTrigger}
        onKeyDown={(event: KeyboardEvent) => {
          if (event.key === "ArrowDown") {
            event.preventDefault();
            setOpen(true);
          }
        }}
      >
        <FilterValueTrigger labels={labels} aria-label={ariaLabel} />
      </span>
    </Dropdown>
  );
}
