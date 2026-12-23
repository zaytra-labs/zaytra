"use client";

import type { ComponentProps } from "react";
import ReactPhoneNumberInput, {
  formatPhoneNumberIntl,
  isPossiblePhoneNumber,
  isSupportedCountry,
  parsePhoneNumber,
  type Country,
} from "react-phone-number-input";

import { cn } from "zaytra/admin";

const styles = {
  input:
    "min-h-9 px-3 text-foreground bg-card border border-input rounded-md transition-all duration-200 hover:border-primary/90 focus-within:border-primary focus-within:shadow-[0_0_0_3px_color-mix(in_oklab,_var(--primary)_30%,_transparent)] [&_.PhoneInputInput]:self-stretch [&_.PhoneInputInput]:w-full [&_.PhoneInputInput]:p-0 [&_.PhoneInputInput]:text-inherit [&_.PhoneInputInput]:[font:inherit] [&_.PhoneInputInput]:bg-transparent [&_.PhoneInputInput]:border-0 [&_.PhoneInputInput]:outline-0 [&_.PhoneInputCountrySelect]:text-foreground [&_.PhoneInputCountrySelectArrow]:text-muted-foreground [&_.PhoneInputCountryIcon--border]:shadow-[0_0_0_1px_var(--border)]",
  error:
    "border-destructive hover:border-destructive focus-within:border-destructive focus-within:shadow-[0_0_0_3px_color-mix(in_oklab,_var(--destructive)_10%,_transparent)]",
  disabled: "text-muted-foreground/60 bg-muted cursor-not-allowed",
};

type ReactPhoneNumberInputProps = ComponentProps<typeof ReactPhoneNumberInput>;

export interface PhoneNumberInputProps extends Omit<
  ReactPhoneNumberInputProps,
  "defaultCountry" | "onChange" | "value"
> {
  defaultCountry?: Country;
  onChange: (value: string) => void;
  status?: "error";
  value?: string | null;
}

export function PhoneNumberInput({
  className,
  countrySelectProps,
  defaultCountry = "UA",
  disabled,
  onChange,
  readOnly,
  status,
  value,
  ...props
}: PhoneNumberInputProps) {
  return (
    <ReactPhoneNumberInput
      {...props}
      className={cn(
        styles.input,
        status === "error" && styles.error,
        disabled && styles.disabled,
        className,
      )}
      countryCallingCodeEditable={false}
      countrySelectProps={{
        ...countrySelectProps,
        disabled: disabled || readOnly,
      }}
      defaultCountry={defaultCountry}
      disabled={disabled}
      international
      readOnly={readOnly}
      value={value || undefined}
      onChange={(nextValue) => onChange(nextValue ?? "")}
    />
  );
}

export function normalizePhoneNumber(value: string | null | undefined): string {
  const trimmed = value?.trim() ?? "";
  if (!trimmed) {
    return "";
  }

  try {
    return parsePhoneNumber(trimmed)?.number ?? trimmed;
  } catch {
    return trimmed;
  }
}

export function formatPhoneNumberInternational(value: string | null | undefined): string {
  const normalized = normalizePhoneNumber(value);
  if (!normalized) {
    return "";
  }

  try {
    return formatPhoneNumberIntl(normalized) || normalized;
  } catch {
    return normalized;
  }
}

export function isPossibleInternationalPhoneNumber(value: string): boolean {
  if (!value) {
    return true;
  }

  try {
    return value.startsWith("+") && isPossiblePhoneNumber(value);
  } catch {
    return false;
  }
}

export function getPhoneCountry(
  value: string | null | undefined,
  fallback: Country = "UA",
): Country {
  const country = value?.trim().toUpperCase() ?? "";
  return isSupportedCountry(country) ? (country as Country) : fallback;
}
