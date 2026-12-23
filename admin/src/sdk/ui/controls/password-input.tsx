"use client";

import { useState, type ComponentProps, type ReactNode } from "react";
import { LuEye, LuEyeOff } from "react-icons/lu";

import { Input } from "../shadcn/input";
import { cn } from "../shadcn/utils";

export type PasswordInputProps = Omit<ComponentProps<typeof Input>, "type" | "prefix"> & {
  /** Icon at the start of the field */
  startIcon?: ReactNode;
  /** Accessible labels of the visibility toggle */
  showLabel?: string;
  hideLabel?: string;
};

/** Password field with a visibility toggle. */
export function PasswordInput({
  className,
  showLabel = "Show password",
  hideLabel = "Hide password",
  disabled,
  startIcon,
  ...props
}: PasswordInputProps) {
  const [visible, setVisible] = useState(false);
  return (
    <div className="relative w-full">
      {startIcon ? (
        <span className="pointer-events-none absolute inset-y-0 left-0 flex w-9 items-center justify-center text-muted-foreground [&_svg]:size-4">
          {startIcon}
        </span>
      ) : null}
      <Input
        type={visible ? "text" : "password"}
        className={cn("pr-9", startIcon && "pl-9", className)}
        disabled={disabled}
        {...props}
      />
      <button
        type="button"
        tabIndex={-1}
        disabled={disabled}
        aria-label={visible ? hideLabel : showLabel}
        aria-pressed={visible}
        className="absolute inset-y-0 right-0 flex w-9 items-center justify-center text-muted-foreground transition-colors hover:text-foreground disabled:pointer-events-none disabled:opacity-50"
        onClick={() => setVisible((value) => !value)}
      >
        {visible ? <LuEyeOff className="size-4" /> : <LuEye className="size-4" />}
      </button>
    </div>
  );
}
