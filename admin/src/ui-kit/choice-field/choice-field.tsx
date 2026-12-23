"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { RadioGroup as RadioGroupPrimitive } from "radix-ui";
import { ConsequencePanel } from "./consequence-panel";
import { cn, RadioGroup, RadioGroupItem, SegmentedControl, Text } from "zaytra/admin";

const styles = {
  cards: "grid grid-cols-1 gap-3",
  twoColumns: "md:grid-cols-2",
  threeColumns: "md:grid-cols-3",
  option: [
    "flex h-auto min-h-10 w-full items-center justify-start rounded-lg border border-border bg-background p-3 text-left whitespace-normal transition-colors duration-200 outline-none",
    "hover:border-primary/50 hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50",
    "data-[state=checked]:border-primary",
    "disabled:cursor-not-allowed disabled:opacity-50",
  ].join(" "),
  content: "flex min-w-0 items-center gap-3",
  copy: "flex min-w-0 flex-col items-start",
  title: "text-sm leading-[1.5714] font-medium text-inherit",
  description: "text-xs leading-[1.6667] text-muted-foreground",
  icon: "flex shrink-0 items-center justify-center text-base text-foreground",
  consequence: "mt-2",
  list: "flex w-full flex-col gap-2",
  listItem: "w-full rounded-md border border-border px-3 py-2",
  listItemChecked: "border-primary",
  listRadio: "flex w-full items-start gap-2",
  listContent: "mt-3 ps-6",
};

export type ChoiceVariant = "segmented" | "cards" | "list";

export interface ChoiceOption<T extends string> {
  value: T;
  label: ReactNode;
  /** Explanation below the name (cards, list) */
  description?: ReactNode;
  /** Icon (cards, segmented) */
  icon?: ReactNode;
  /** Consequences of the choice; shown in `ConsequencePanel` below the field when `showConsequence` is set */
  consequence?: ReactNode;
  /** `warning` for a choice with irreversible consequences */
  consequenceTone?: "default" | "warning";
  /** Fields inside the card of the selected option (list), for example a block reason */
  content?: ReactNode;
  disabled?: boolean;
}

export interface ChoiceFieldProps<T extends string> {
  value?: T;
  options: readonly ChoiceOption<T>[];
  onChange: (value: T) => void;
  /** `segmented` for short labels, `cards` for large options with icons, `list` for long descriptions */
  variant?: ChoiceVariant;
  ariaLabel: string;
  /** Number of columns for `cards` */
  columns?: 1 | 2 | 3;
  /** Shows the `consequence` of the selected option below the field */
  showConsequence?: boolean;
  disabled?: boolean;
  /** Focus the selected (otherwise the first available) option on mount */
  autoFocus?: boolean;
  testId?: string;
  getOptionTestId?: (value: T) => string;
}

/** Choice of one option out of several: segmented, cards or list. */
export function ChoiceField<T extends string>({
  value,
  options,
  onChange,
  variant = "segmented",
  ariaLabel,
  columns = 1,
  showConsequence = false,
  disabled = false,
  autoFocus = false,
  testId,
  getOptionTestId,
}: ChoiceFieldProps<T>) {
  const rootRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!autoFocus) {
      return;
    }
    const items = rootRef.current?.querySelectorAll<HTMLElement>(
      '[role="radio"]:not([disabled]), [role="radio"]:not([data-disabled])',
    );
    const target =
      Array.from(items ?? []).find(
        (item) =>
          item.getAttribute("data-state") === "checked" || item.getAttribute("data-state") === "on",
      ) ?? items?.[0];
    target?.focus();
  }, [autoFocus]);
  const selected = options.find((option) => option.value === value);

  const control = (() => {
    if (variant === "segmented") {
      return (
        <SegmentedControl<T>
          block
          aria-label={ariaLabel}
          value={value}
          disabled={disabled}
          data-testid={testId}
          onChange={onChange}
          options={options.map((option) => ({
            value: option.value,
            disabled: option.disabled,
            icon: option.icon,
            label: <span data-testid={getOptionTestId?.(option.value)}>{option.label}</span>,
          }))}
        />
      );
    }
    if (variant === "list") {
      return (
        <RadioGroup
          className={styles.list}
          aria-label={ariaLabel}
          value={value ?? ""}
          disabled={disabled}
          data-testid={testId}
          onValueChange={(next) => onChange(next as T)}
        >
          {options.map((option) => {
            const checked = option.value === value;
            const id = `${testId ?? "choice"}-${option.value}`;
            return (
              <div
                key={option.value}
                className={cn(styles.listItem, checked && styles.listItemChecked)}
              >
                <label htmlFor={id} className={styles.listRadio}>
                  <RadioGroupItem
                    id={id}
                    value={option.value}
                    disabled={option.disabled}
                    className="mt-[3px]"
                    data-testid={getOptionTestId?.(option.value)}
                  />
                  <div className="flex flex-col">
                    <Text strong>{option.label}</Text>
                    {option.description ? <Text tone="secondary">{option.description}</Text> : null}
                  </div>
                </label>
                {checked && option.content ? (
                  <div className={styles.listContent}>{option.content}</div>
                ) : null}
              </div>
            );
          })}
        </RadioGroup>
      );
    }
    return (
      <RadioGroupPrimitive.Root
        className={cn(
          styles.cards,
          columns === 2 && styles.twoColumns,
          columns === 3 && styles.threeColumns,
        )}
        aria-label={ariaLabel}
        value={value ?? ""}
        disabled={disabled}
        data-testid={testId}
        onValueChange={(next) => onChange(next as T)}
      >
        {options.map((option) => (
          <RadioGroupPrimitive.Item
            key={option.value}
            value={option.value}
            className={styles.option}
            disabled={option.disabled}
            data-testid={getOptionTestId?.(option.value)}
          >
            <span className={styles.content}>
              {option.icon ? (
                <span className={styles.icon} aria-hidden>
                  {option.icon}
                </span>
              ) : null}
              <span className={styles.copy}>
                <Text className={styles.title}>{option.label}</Text>
                {option.description ? (
                  <Text className={styles.description}>{option.description}</Text>
                ) : null}
              </span>
            </span>
          </RadioGroupPrimitive.Item>
        ))}
      </RadioGroupPrimitive.Root>
    );
  })();

  return (
    <div className="flex flex-col" ref={rootRef}>
      {control}
      {showConsequence ? (
        <ConsequencePanel
          tone={selected?.consequenceTone}
          className={styles.consequence}
          testId={testId ? `${testId}-consequence` : undefined}
        >
          {selected?.consequence}
        </ConsequencePanel>
      ) : null}
    </div>
  );
}
