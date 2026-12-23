"use client";

import { Fragment, type KeyboardEvent, type ReactNode } from "react";
import { cropLabelMiddle } from "../../core/crop-label";
import { filterStopProps } from "./filter-navigation";
import { EMPTY_VALUE_PLACEHOLDER, fieldInputClass, filterStyles as styles } from "./styles";
import { Tooltip, TooltipTrigger, TooltipContent, Text, Input, cn } from "zaytra/admin";

/** Wrapper of a filter value; the value fields color their text and `""` hint themselves. */
export function FilterValueField({ children }: { children: ReactNode }) {
  return <>{children}</>;
}

/** A tag is a filter bar cursor stop: focus highlights it the same way as hover. */
const tagStopProps = (focusable: boolean | undefined, label: string) =>
  focusable ? { role: "button", "aria-label": label, ...filterStopProps } : {};

/** Filter value tag; a truncated label is shown in full in the tooltip. */
export function FilterValueTag({ label, focusable }: { label: string; focusable?: boolean }) {
  const cropped = cropLabelMiddle(label);
  const tag = (
    <span className={styles.valueTag} {...tagStopProps(focusable, label)}>
      {cropped}
    </span>
  );
  return cropped === label ? (
    tag
  ) : (
    <Tooltip delayDuration={500}>
      <TooltipTrigger asChild>
        <span className="inline-flex">{tag}</span>
      </TooltipTrigger>
      <TooltipContent side="top">{label}</TooltipContent>
    </Tooltip>
  );
}

/** Separator between filter values: `[A] or [B]`. */
export function FilterValueSeparator() {
  return (
    <Text tone="secondary" className={styles.valueSeparator}>
      OR
    </Text>
  );
}

/** `+N` tag with hidden values; the full names are shown in the tooltip. */
function FilterValueOverflowTag({ labels, focusable }: { labels: string[]; focusable?: boolean }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span className={styles.valueTag} {...tagStopProps(focusable, labels.join(", "))}>
          {`+${labels.length}`}
        </span>
      </TooltipTrigger>
      <TooltipContent side="top">
        {labels.map((label, index) => (
          <div key={index}>{label}</div>
        ))}
      </TooltipContent>
    </Tooltip>
  );
}

/**
 * Filter values as tags joined by `or`. With `maxVisible`, the remaining values collapse into a `+N` tag:
 * `[A] or [B] or [+3]`. With `focusable`, each tag is a separate filter bar cursor stop.
 */
export function FilterValueTags({
  labels,
  maxVisible,
  focusable,
}: {
  labels: string[];
  maxVisible?: number;
  focusable?: boolean;
}) {
  const visible = maxVisible === undefined ? labels : labels.slice(0, maxVisible);
  const hidden = labels.slice(visible.length);
  return (
    <span className={styles.valueTags}>
      {visible.map((label, index) => (
        <Fragment key={index}>
          {index > 0 && <FilterValueSeparator />}
          <FilterValueTag label={label} focusable={focusable} />
        </Fragment>
      ))}
      {hidden.length > 0 && (
        <>
          <FilterValueSeparator />
          <FilterValueOverflowTag labels={hidden} focusable={focusable} />
        </>
      )}
    </span>
  );
}

/** Number of value tags before the rest collapse into `+N`. */
const VISIBLE_VALUE_TAGS = 2;

export interface IFilterValueTriggerProps {
  labels: string[];
  /** Opens the value picker; without it the click is handled by the wrapper (for example, Dropdown). */
  onOpen?: () => void;
  "aria-label": string;
}

/**
 * A value chosen from a list or in an external window (entity picker): with no value, an input field with
 * `""`; with a value, tags joined by `or`. Click, Enter or Space opens the picker.
 */
export function FilterValueTrigger({
  labels,
  onOpen,
  "aria-label": ariaLabel,
}: IFilterValueTriggerProps) {
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      // The click bubbles to the wrapper, which opens the picker if `onOpen` is not passed.
      event.currentTarget.click();
    }
  };

  if (labels.length === 0) {
    return (
      <Input
        className={cn(
          fieldInputClass,
          styles.valueField,
          styles.autoWidthInput,
          "h-6 cursor-pointer text-center",
        )}
        readOnly
        {...filterStopProps}
        aria-label={ariaLabel}
        placeholder={EMPTY_VALUE_PLACEHOLDER}
        onClick={onOpen}
        onKeyDown={onKeyDown}
      />
    );
  }

  return (
    // The cursor stops are the tags themselves; Enter and Space on a tag bubble here and open the picker.
    <span
      role="group"
      className={styles.valueTrigger}
      aria-label={ariaLabel}
      onClick={onOpen}
      onKeyDown={onKeyDown}
    >
      <FilterValueTags labels={labels} maxVisible={VISIBLE_VALUE_TAGS} focusable />
    </span>
  );
}
