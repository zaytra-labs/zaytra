"use client";

import { FormattedMessage, useIntl, type IntlShape } from "react-intl";
import { useEffect, useState } from "react";
import type { AuthCode, AuthError } from "../protocol";
import { LuTriangleAlert, LuX } from "react-icons/lu";
import { Alert, AlertTitle, AlertDescription, Button } from "zaytra/admin";

const messages: Partial<Record<AuthCode, string>> = {
  SIGN_IN_REQUIRED: "admin.auth.session.signedOut",
  INVALID_CREDENTIALS: "admin.auth.session.invalidCredentials",
  INVALID_REQUEST: "admin.auth.session.invalid",
  EMAIL_UNAVAILABLE: "admin.auth.session.emailUnavailable",
  EMAIL_UNCHANGED: "admin.auth.session.emailUnchanged",
  INVALID_TICKET: "admin.auth.session.invalidTicket",
  TRANSACTION_EXPIRED: "admin.auth.session.expired",
  SIGNUP_DISABLED: "admin.auth.session.disabled",
  TOKEN_INVALID: "admin.auth.session.badToken",
  SESSION_INVALID: "admin.auth.session.signedOut",
  GRANT_REVOKED: "admin.auth.session.signedOut",
  TOKEN_EXPIRED: "admin.auth.session.signedOut",
  LOGIN_CHANGED: "admin.auth.session.changed",
  TENANT_SUSPENDED: "admin.auth.session.suspended",
  ADMIN_CONTEXT_SCOPE_INVALID: "admin.auth.session.scope",
  FORBIDDEN: "admin.auth.session.denied",
  REAUTHENTICATION_REQUIRED: "admin.auth.session.recent",
  REVERIFIED: "admin.auth.session.reverified",
  RATE_LIMITED: "admin.auth.session.limited",
  AUTH_UNAVAILABLE: "admin.auth.session.unavailable",
  AUTH_CONFIGURATION_ERROR: "admin.auth.session.config",
  DELIVERY_UNAVAILABLE: "admin.auth.session.delivery",
  LOGOUT_UNCONFIRMED: "admin.auth.session.unconfirmed",
  ACCESS_DENIED: "admin.auth.session.cancelled",
};

/**
 * The catalog message of a code. Codes without an Admin wording use the `@zaytra/auth` string of
 * the same code, which the `auth` catalog holds for every code.
 */
function messageId(code: AuthCode) {
  return messages[code] ?? "admin.auth.ui.errors." + code;
}

export function describeAuthError(intl: IntlShape, issue: AuthError) {
  const text = intl.formatMessage({
    id: messageId(issue.code),
  });
  return issue.retryAfter
    ? text +
        " " +
        intl.formatMessage({ id: "admin.auth.session.wait" }, { seconds: issue.retryAfter })
    : text;
}

export function useRetryDelay(issue?: AuthError | null) {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const until = Date.now() + (issue?.retryAfter ?? 0) * 1000;
    setSeconds(issue?.retryAfter ?? 0);
    if (!issue?.retryAfter) {
      return;
    }
    const interval = setInterval(() => {
      const remaining = Math.max(0, Math.ceil((until - Date.now()) / 1000));
      setSeconds(remaining);
      if (!remaining) {
        clearInterval(interval);
      }
    }, 1000);
    return () => clearInterval(interval);
  }, [issue]);
  return seconds;
}

export function AuthIssue({
  issue,
  seconds,
  onClose,
  onReverify,
}: {
  issue: AuthError;
  seconds?: number;
  onClose?: () => void;
  /** Offered for `REAUTHENTICATION_REQUIRED`: opens the reverification dialog. */
  onReverify?: () => void;
}) {
  const intl = useIntl();
  return (
    <Alert variant="destructive" className={onClose ? "pr-10" : undefined}>
      <LuTriangleAlert />
      {onClose ? (
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          className="absolute top-2.5 right-2.5 text-muted-foreground"
          aria-label={intl.formatMessage({ id: "admin.auth.session.dismiss" })}
          onClick={onClose}
        >
          <LuX />
        </Button>
      ) : null}
      <AlertTitle>
        <FormattedMessage id={messageId(issue.code)} />
      </AlertTitle>
      {seconds ? (
        <AlertDescription>
          <FormattedMessage id="admin.auth.session.wait" values={{ seconds }} />
        </AlertDescription>
      ) : null}
      {onReverify && issue.code === "REAUTHENTICATION_REQUIRED" ? (
        <AlertDescription>
          <Button type="button" size="sm" variant="outline" className="mt-2" onClick={onReverify}>
            <FormattedMessage id="admin.auth.session.reverify" />
          </Button>
        </AlertDescription>
      ) : null}
    </Alert>
  );
}
