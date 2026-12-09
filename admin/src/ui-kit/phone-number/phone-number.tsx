"use client";

import type { ComponentProps } from "react";
import ReactPhoneNumberInput, {
  formatPhoneNumberIntl,
  isPossiblePhoneNumber,
  isSupportedCountry,
  parsePhoneNumber,
  type Country,
} from "react-phone-number-input";
import { createStyles } from "antd-style";

const useStyles = createStyles(({ token }) => ({
  input: {
    minHeight: token.controlHeight,
    paddingInline: token.paddingSM,
    color: token.colorText,
    background: token.colorBgContainer,
    border: `1px solid ${token.colorBorder}`,
    borderRadius: token.borderRadius,
    transition: `all ${token.motionDurationMid}`,
    "&:hover": { borderColor: token.colorPrimaryHover },
    "&:focus-within": {
      borderColor: token.colorPrimary,
      boxShadow: `0 0 0 ${token.controlOutlineWidth}px ${token.colorPrimaryBorder}`,
    },
    "& .PhoneInputInput": {
      alignSelf: "stretch",
      width: "100%",
      padding: 0,
      color: "inherit",
      font: "inherit",
      background: "transparent",
      border: 0,
      outline: 0,
    },
    "& .PhoneInputCountrySelect": { color: token.colorText },
    "& .PhoneInputCountrySelectArrow": { color: token.colorTextSecondary },
    "& .PhoneInputCountryIcon--border": {
      boxShadow: `0 0 0 1px ${token.colorBorderSecondary}`,
    },
  },
  error: {
    borderColor: token.colorError,
    "&:hover, &:focus-within": { borderColor: token.colorError },
    "&:focus-within": { boxShadow: `0 0 0 ${token.controlOutlineWidth}px ${token.colorErrorBg}` },
  },
  disabled: {
    color: token.colorTextDisabled,
    background: token.colorBgContainerDisabled,
    cursor: "not-allowed",
  },
}));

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
  const { styles, cx } = useStyles();

  return (
    <ReactPhoneNumberInput
      {...props}
      className={cx(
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
