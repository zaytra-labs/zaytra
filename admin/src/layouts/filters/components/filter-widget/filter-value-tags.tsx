"use client";

import { Fragment, type KeyboardEvent, type ReactNode } from "react";
import { ConfigProvider, Input, Tooltip, Typography, theme } from "antd";
import { cropLabelMiddle } from "../../core/crop-label";
import { filterStopProps } from "./filter-navigation";
import { EMPTY_VALUE_PLACEHOLDER, fieldRootStyle, useStyles } from "./styles";

/**
 * Filter value theme: the empty-value hint (`""`) is shown in the value color.
 * The entered text color is set via the controls' `styles` slots so their popups are not recolored.
 */
export function FilterValueField({ children }: { children: ReactNode }) {
  const { token } = theme.useToken();
  const placeholder = { colorTextPlaceholder: token.colorPrimary };
  return (
    <ConfigProvider
      theme={{
        components: {
          Input: placeholder,
          InputNumber: placeholder,
          DatePicker: placeholder,
        },
      }}
    >
      {children}
    </ConfigProvider>
  );
}

/** A tag is a filter bar cursor stop: focus highlights it the same way as hover. */
const tagStopProps = (focusable: boolean | undefined, label: string) =>
  focusable ? { role: "button", "aria-label": label, ...filterStopProps } : {};

/** The tag tooltip opens both on hover and on keyboard focus. */
const TAG_TOOLTIP_TRIGGER: ("hover" | "focus")[] = ["hover", "focus"];

/** Filter value tag; a truncated label is shown in full in the tooltip. */
export function FilterValueTag({ label, focusable }: { label: string; focusable?: boolean }) {
  const { styles } = useStyles();
  const cropped = cropLabelMiddle(label);
  const tag = (
    <span className={styles.valueTag} {...tagStopProps(focusable, label)}>
      {cropped}
    </span>
  );
  return cropped === label ? (
    tag
  ) : (
    <Tooltip
      title={label}
      trigger={TAG_TOOLTIP_TRIGGER}
      mouseEnterDelay={0.5}
      placement="topLeft"
      arrow={false}
    >
      {tag}
    </Tooltip>
  );
}

/** Separator between filter values: `[A] or [B]`. */
export function FilterValueSeparator() {
  const { styles } = useStyles();
  return (
    <Typography.Text type="secondary" className={styles.valueSeparator}>
      OR
    </Typography.Text>
  );
}

/** `+N` tag with hidden values; the full names are shown in the tooltip. */
function FilterValueOverflowTag({ labels, focusable }: { labels: string[]; focusable?: boolean }) {
  const { styles } = useStyles();
  return (
    <Tooltip
      title={labels.map((label, index) => (
        <div key={index}>{label}</div>
      ))}
      trigger={TAG_TOOLTIP_TRIGGER}
      placement="topLeft"
      arrow={false}
    >
      <span className={styles.valueTag} {...tagStopProps(focusable, labels.join(", "))}>
        {`+${labels.length}`}
      </span>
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
  const { styles } = useStyles();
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
  const { styles } = useStyles();
  const { token } = theme.useToken();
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
        readOnly
        {...filterStopProps}
        size="small"
        variant="borderless"
        aria-label={ariaLabel}
        placeholder={EMPTY_VALUE_PLACEHOLDER}
        classNames={{ root: styles.valueField, input: styles.autoWidthInput }}
        styles={{
          root: { ...fieldRootStyle, cursor: "pointer" },
          input: { color: token.colorPrimary, textAlign: "center", cursor: "pointer" },
        }}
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
