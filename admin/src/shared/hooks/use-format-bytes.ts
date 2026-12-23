"use client";

import { useCallback } from "react";
import { useIntl } from "react-intl";
import { formatBytes } from "../utils/format-bytes";

/** Formats a file size or a storage limit with the number format of the current locale. */
export function useFormatBytes() {
  const intl = useIntl();
  return useCallback(
    (bytes: number) =>
      formatBytes(bytes, (value) => intl.formatNumber(value, { maximumFractionDigits: 1 })),
    [intl],
  );
}
