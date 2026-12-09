"use client";

import type { IntlShape } from "react-intl";
import { FormattedMessage } from "react-intl";
import type { ReactNode } from "react";

export function isAdminMessageId(value: unknown): value is string {
  return typeof value === "string" && value.startsWith("admin.");
}

export function formatAdminMessage(intl: IntlShape, value: string): string {
  return isAdminMessageId(value) ? intl.formatMessage({ id: value }) : value;
}

export interface LocalizedMessageProps {
  value: ReactNode;
}

export function LocalizedMessage({ value }: LocalizedMessageProps) {
  return isAdminMessageId(value) ? <FormattedMessage id={value} /> : value;
}
