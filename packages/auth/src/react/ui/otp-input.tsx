import { useRef, type ClipboardEvent, type KeyboardEvent } from "react";
import { cn } from "./utils.js";

interface OtpInputProps {
  length: number;
  value: string;
  onChange(value: string): void;
  /** Called once every slot is filled. */
  onComplete?(value: string): void;
  disabled?: boolean;
  invalid?: boolean;
  autoFocus?: boolean;
  label: string;
}

/** A segmented one-time code field: one input per digit, paste and arrow-key aware. */
function OtpInput({
  length,
  value,
  onChange,
  onComplete,
  disabled,
  invalid,
  autoFocus,
  label,
}: OtpInputProps) {
  const inputs = useRef<(HTMLInputElement | null)[]>([]);
  const digits = Array.from({ length }, (_, index) => value[index] ?? "");

  function update(next: string, focus: number) {
    const clean = next.replace(/\D/g, "").slice(0, length);
    onChange(clean);
    inputs.current[Math.min(focus, length - 1)]?.focus();
    if (clean.length === length) {
      onComplete?.(clean);
    }
  }

  function onKeyDown(index: number, event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Backspace" && !digits[index] && index > 0) {
      event.preventDefault();
      update(value.slice(0, index - 1) + value.slice(index), index - 1);
    } else if (event.key === "ArrowLeft" && index > 0) {
      inputs.current[index - 1]?.focus();
    } else if (event.key === "ArrowRight" && index < length - 1) {
      inputs.current[index + 1]?.focus();
    }
  }

  function onPaste(event: ClipboardEvent<HTMLInputElement>) {
    event.preventDefault();
    const pasted = event.clipboardData.getData("text").replace(/\D/g, "");
    update(pasted, pasted.length);
  }

  return (
    <div role="group" aria-label={label} className="flex items-center justify-center gap-2">
      {digits.map((digit, index) => (
        <input
          key={index}
          ref={(element) => {
            inputs.current[index] = element;
          }}
          data-slot="otp-input"
          inputMode="numeric"
          autoComplete={index === 0 ? "one-time-code" : "off"}
          aria-label={label + " " + (index + 1)}
          aria-invalid={invalid || undefined}
          autoFocus={autoFocus && index === 0}
          disabled={disabled}
          maxLength={length}
          value={digit}
          onPaste={onPaste}
          onKeyDown={(event) => onKeyDown(index, event)}
          onFocus={(event) => event.currentTarget.select()}
          onChange={(event) => {
            const typed = event.target.value.replace(/\D/g, "");
            if (!typed) {
              update(value.slice(0, index) + value.slice(index + 1), index);
              return;
            }
            // Autofill can put the whole code into one slot.
            const next =
              typed.length > 1
                ? value.slice(0, index) + typed
                : value.slice(0, index) + typed + value.slice(index + 1);
            update(next, index + typed.length);
          }}
          className={cn(
            "h-12 w-11 min-w-0 rounded-lg border border-input bg-transparent text-center text-lg font-medium shadow-xs transition-[color,box-shadow] outline-none dark:bg-input/30",
            "focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50",
            "aria-invalid:border-destructive aria-invalid:ring-destructive/20 disabled:opacity-50",
          )}
        />
      ))}
    </div>
  );
}

export { OtpInput };
