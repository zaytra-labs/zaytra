"use client";

import { useEffect, useState, type ComponentProps } from "react";

import { Input } from "../shadcn/input";

export type NumberInputProps = Omit<
  ComponentProps<typeof Input>,
  "type" | "value" | "defaultValue" | "onChange" | "min" | "max"
> & {
  value?: number | null;
  onChange?: (value: number | null) => void;
  min?: number;
  max?: number;
  step?: number;
  /** Digits after the decimal point; integers when `0` */
  precision?: number;
  onPressEnter?: () => void;
};

const format = (value: number | null | undefined) =>
  value === null || value === undefined || Number.isNaN(value) ? "" : String(value);

/**
 * Numeric field (a text input with a numeric keyboard, without browser spinners): emits a number or
 * `null` for an empty value, clamped to `min`/`max` on blur.
 */
export function NumberInput({
  value,
  onChange,
  min,
  max,
  step,
  precision,
  onPressEnter,
  onBlur,
  onKeyDown,
  ...props
}: NumberInputProps) {
  const [text, setText] = useState(format(value));

  useEffect(() => {
    setText((current) => (Number(current) === value && current !== "" ? current : format(value)));
  }, [value]);

  const commit = (raw: string) => {
    if (raw.trim() === "") {
      onChange?.(null);
      return;
    }
    let next = Number(raw);
    if (Number.isNaN(next)) {
      setText(format(value));
      return;
    }
    if (min !== undefined) {
      next = Math.max(min, next);
    }
    if (max !== undefined) {
      next = Math.min(max, next);
    }
    if (precision !== undefined) {
      next = Number(next.toFixed(precision));
    }
    setText(format(next));
    if (next !== value) {
      onChange?.(next);
    }
  };

  return (
    <Input
      type="text"
      inputMode={precision === 0 ? "numeric" : "decimal"}
      min={min}
      max={max}
      step={step ?? (precision === undefined ? undefined : 1 / 10 ** precision)}
      value={text}
      onChange={(event) => {
        setText(event.target.value);
        const parsed = Number(event.target.value);
        if (event.target.value.trim() === "") {
          onChange?.(null);
        } else if (
          !Number.isNaN(parsed) &&
          (min === undefined || parsed >= min) &&
          (max === undefined || parsed <= max)
        ) {
          onChange?.(precision === undefined ? parsed : Number(parsed.toFixed(precision)));
        }
      }}
      onBlur={(event) => {
        commit(event.target.value);
        onBlur?.(event);
      }}
      onKeyDown={(event) => {
        if (event.key === "Enter") {
          commit(event.currentTarget.value);
          onPressEnter?.();
        }
        onKeyDown?.(event);
      }}
      {...props}
    />
  );
}
