"use client";

import { useId, type ReactNode } from "react";
import { Checkbox, Text, cn } from "zaytra/admin";

export interface CheckboxCardProps {
  title: ReactNode;
  description?: ReactNode;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  testId?: string;
}

/** An independent option with an explanation; the whole card toggles it. */
export function CheckboxCard({
  title,
  description,
  checked,
  onChange,
  disabled = false,
  testId,
}: CheckboxCardProps) {
  const id = useId();
  return (
    <label
      htmlFor={id}
      className={cn(
        "flex w-full items-start gap-2 rounded-md border border-border px-3 py-2",
        disabled ? "cursor-not-allowed" : "cursor-pointer",
      )}
    >
      <Checkbox
        id={id}
        className="mt-[3px]"
        checked={checked}
        disabled={disabled}
        aria-describedby={description ? id + "-description" : undefined}
        aria-labelledby={id + "-title"}
        data-testid={testId}
        onCheckedChange={(next) => onChange(next === true)}
      />
      <span className="flex flex-col">
        <Text id={id + "-title"} strong>
          {title}
        </Text>
        {description && (
          <Text id={id + "-description"} tone="secondary">
            {description}
          </Text>
        )}
      </span>
    </label>
  );
}
