"use client";

import { CombinedGraphQLErrors, ServerError } from "@apollo/client/errors";
import { useIntl } from "react-intl";
import { ConfirmError, ErrorState } from "zaytra/admin";

const messages = {
  denied: {
    id: "admin.ops.error.denied",
    defaultMessage: "Your operator role does not allow this.",
  },
  recentSignIn: {
    id: "admin.ops.error.recentSignIn",
    defaultMessage: "Confirm your identity, then repeat the action.",
  },
};

/**
 * The code the Admin server or the owning service attached. A service answers 403 without a code
 * when the operator lacks the capability.
 */
export function opsErrorCode(error: unknown): string | undefined {
  if (CombinedGraphQLErrors.is(error)) {
    const coded = error.errors.find((item) => typeof item.extensions?.code === "string");
    return (coded?.extensions?.code as string | undefined) ?? error.errors[0]?.message;
  }
  if (ServerError.is(error)) {
    try {
      const body = JSON.parse(error.bodyText) as { errors?: { extensions?: { code?: string } }[] };
      const code = body.errors?.[0]?.extensions?.code;
      if (code) {
        return code;
      }
    } catch {
      // A body that is not JSON is reported by its status.
    }
    return error.statusCode === 403 ? "ACCESS_DENIED" : "HTTP_" + error.statusCode;
  }
  return error instanceof Error ? error.message : undefined;
}

/** Text of an Ops failure for an error banner or a toast. */
export function useOpsErrorText() {
  const intl = useIntl();
  return (error: unknown) => {
    const code = opsErrorCode(error);
    switch (code) {
      case "ACCESS_DENIED":
        return intl.formatMessage(messages.denied);
      case "REAUTHENTICATION_REQUIRED":
        return intl.formatMessage(messages.recentSignIn);
      default:
        return code ?? "";
    }
  };
}

export function OpsErrorState({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const text = useOpsErrorText();
  return <ErrorState description={text(error)} onRetry={onRetry} />;
}

/**
 * Hooks rethrow Ops failures with readable text: `useModalForm` and `useConfirm` show the message
 * of what `onSubmit` or `onConfirm` throws.
 */
export function useOpsFailure() {
  const text = useOpsErrorText();
  return (error: unknown) =>
    new ConfirmError(text(error) || (error instanceof Error ? error.message : ""));
}
