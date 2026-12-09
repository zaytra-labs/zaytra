"use client";

import { App } from "antd";
import { useMemo } from "react";
import { useIntl } from "react-intl";
import { formatAdminMessage } from "../localized-message";

/** User-level error from GraphQL (`userErrors`) */
export interface IToastUserError {
  readonly message: string;
}

export interface IToast {
  success: (messageIdOrText: string) => void;
  error: (messageIdOrText: string) => void;
  warning: (messageIdOrText: string) => void;
  info: (messageIdOrText: string) => void;
  /**
   * Toast from a mutation result: shows the first server error or `fallbackKey`
   * (intl key, "Unexpected error" by default). Returns `true` if there were errors.
   */
  userErrors: (
    errors: readonly IToastUserError[] | null | undefined,
    fallbackKey?: string,
  ) => boolean;
}

const DEFAULT_FALLBACK_KEY = "admin.core.common.unexpectedError";

/**
 * The single toast helper. Accepts an intl key (`admin.*`) or ready server text;
 * keys are translated, everything else is shown as is.
 */
export function useToast(): IToast {
  const { message } = App.useApp();
  const intl = useIntl();

  return useMemo(
    () => ({
      success: (value) => void message.success(formatAdminMessage(intl, value)),
      error: (value) => void message.error(formatAdminMessage(intl, value)),
      warning: (value) => void message.warning(formatAdminMessage(intl, value)),
      info: (value) => void message.info(formatAdminMessage(intl, value)),
      userErrors: (errors, fallbackKey = DEFAULT_FALLBACK_KEY) => {
        if (!errors?.length) {
          return false;
        }
        void message.error(
          formatAdminMessage(intl, errors[0]?.message || fallbackKey) ||
            intl.formatMessage({ id: fallbackKey }),
        );
        return true;
      },
    }),
    [message, intl],
  );
}
