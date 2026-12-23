/**
 * @e2eScope Ops access
 * @e2e UI-oden — Refuse Ops to an account without an operator role
 * @e2e UI-opgt — Open Ops after the role is assigned and close it after the role is lost
 * @e2e UI-opun — Retry a role that could not be read
 * @e2e UI-opre — Confirm an old sign-in before a change
 * @e2e UI-opsw — Replace the operator in every tab of the browser
 */
"use client";

import { useEffect, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useIntl } from "react-intl";
import { Button, Spinner } from "zaytra/admin";
import { pageSession } from "@/domains/auth/client";
import { AuthIssue, useRetryDelay } from "@/domains/auth/components/auth-issue";
import { useSignOut } from "@/domains/auth/hooks/use-sign-out";
import { opsErrorCode } from "../components/ops-error";
import { usePageSessionView, useOperatorSession } from "./operator-session";

const styles = {
  centered: "flex min-h-screen flex-col items-center justify-center gap-4 p-6 text-center",
  note: "max-w-md text-sm text-muted-foreground",
};

const messages = {
  restoring: { id: "admin.auth.session.restoring" },
  retry: { id: "admin.auth.session.retry" },
  signOut: { id: "admin.auth.session.signOut" },
  noRole: {
    id: "admin.ops.session.noRole",
    defaultMessage: "This account has no operator role on this installation.",
  },
  unavailable: {
    id: "admin.ops.session.unavailable",
    defaultMessage:
      "Your operator access could not be confirmed. Your role may have been revoked, or the service is unavailable.",
  },
};

/** Console pages render only for a signed-in user who currently holds an operator role. */
export function OpsSessionBoundary({ children }: { children: ReactNode }) {
  const intl = useIntl();
  const view = usePageSessionView();
  const signedOut = view.notice === "signed-out";
  const resetSelection = view.notice === "scope-reset";
  const { operator, loading, error, refetch } = useOperatorSession();
  const seconds = useRetryDelay(view.error);
  const { signOut, loading: signingOut } = useSignOut();
  const router = useRouter();
  const path = usePathname();
  useEffect(() => {
    // A sign-out is not a lost session: the next operator starts from the console start page.
    if (signedOut) {
      if (path === "/sign-in") {
        pageSession.acknowledge();
      } else {
        router.replace("/sign-in");
      }
      return;
    }
    // Another operator signed in from another tab: nothing of the previous one stays on screen.
    if (resetSelection) {
      if (path === "/organizations") {
        pageSession.acknowledge();
      } else {
        router.replace("/organizations");
      }
      return;
    }
    if (view.status === "signed-out") {
      router.replace("/sign-in?returnUrl=" + encodeURIComponent(path || "/organizations"));
    }
  }, [path, router, resetSelection, signedOut, view.status]);

  // Ops writes need a recent sign-in, and the dialog must appear over an open form. A cancelled
  // dialog leaves the same error object, so it does not reopen until the next refusal.
  const issue = view.error;
  useEffect(() => {
    if (issue?.code === "REAUTHENTICATION_REQUIRED") {
      pageSession.reverify().catch(() => undefined);
    }
  }, [issue]);

  const signOutButton = (
    <Button variant="outline" type="button" loading={signingOut} onClick={() => void signOut()}>
      {intl.formatMessage(messages.signOut)}
    </Button>
  );
  if (view.status === "blocked" && view.error) {
    return (
      <div className={styles.centered}>
        <AuthIssue issue={view.error} seconds={seconds} />
        <Button
          type="button"
          disabled={!!seconds}
          onClick={() => void pageSession.restore({ force: true })}
        >
          {intl.formatMessage(messages.retry)}
        </Button>
        {signOutButton}
      </div>
    );
  }
  if (view.status !== "signed-in" || loading || resetSelection || signedOut) {
    return (
      <div className={styles.centered}>
        <Spinner className="size-8 text-muted-foreground" />
        {intl.formatMessage(messages.restoring)}
      </div>
    );
  }
  if (!operator) {
    return (
      <div className={styles.centered}>
        <p className={styles.note}>
          {intl.formatMessage(
            !error || opsErrorCode(error) === "ACCESS_DENIED"
              ? messages.noRole
              : messages.unavailable,
          )}
        </p>
        <Button
          type="button"
          onClick={() => {
            // A failed retry shows the same message again.
            refetch().catch(() => undefined);
          }}
        >
          {intl.formatMessage(messages.retry)}
        </Button>
        {signOutButton}
      </div>
    );
  }
  return (
    <>
      {view.error && (
        <AuthIssue
          issue={view.error}
          seconds={seconds}
          onClose={pageSession.dismiss}
          onReverify={() => void pageSession.reverify().catch(() => undefined)}
        />
      )}
      {children}
    </>
  );
}
