/**
 * @e2eScope Session
 * @e2e UI-sstb — Bring a sign-out and a sign-in to the other tabs of the browser
 * @e2e UI-ssrv — End a session that was revoked on another device at the next page load
 * @e2e UI-ssrl — Keep the user signed in when a page is reloaded during a session refresh
 */
"use client";

import { useEffect, useSyncExternalStore, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import { FormattedMessage } from "react-intl";
import { AuthError } from "@zaytra/auth";
import { pageSession } from "../client";
import { useAuth } from "../hooks/use-auth";
import { useSignOut } from "../hooks/use-sign-out";
import { AuthIssue, useRetryDelay } from "./auth-issue";
import { Spinner, Button } from "zaytra/admin";

/** Confirm who the user is, then ask to repeat the refused action. */
async function reverify() {
  try {
    await pageSession.reverify();
    pageSession.notify(new AuthError("REVERIFIED", 409));
  } catch {
    // The dialog was closed: the notice of the refused action stays.
  }
}

/** Keep protected descendants unmounted until the context-free user read has completed. */
export function SessionBoundary({ children }: { children: ReactNode }) {
  const session = useAuth();
  const view = useSyncExternalStore(
    pageSession.subscribe,
    pageSession.getSnapshot,
    pageSession.getServerSnapshot,
  );
  const issue = view.error ?? session.error;
  const signedOut = view.notice === "signed-out";
  const resetSelection = view.notice === "scope-reset";
  const seconds = useRetryDelay(issue);
  const { signOut, loading } = useSignOut();
  const router = useRouter();
  const path = usePathname();
  useEffect(() => {
    if (signedOut) {
      if (path === "/sign-in") {
        pageSession.acknowledge();
      } else {
        router.replace("/sign-in");
      }
      return;
    }
    if (!resetSelection) {
      return;
    }
    if (path === "/workspace") {
      pageSession.acknowledge();
    } else {
      router.replace("/workspace");
    }
  }, [path, router, resetSelection, signedOut]);

  if (session.isLoading || resetSelection || signedOut) {
    return (
      <div
        className="flex flex-col gap-4 items-center justify-center"
        style={{ minHeight: "100vh" }}
      >
        <Spinner className="size-8 text-muted-foreground" />
        <FormattedMessage id="admin.auth.session.restoring" />
      </div>
    );
  }
  if (issue && (view.status === "blocked" || (session.error && !session.user))) {
    return (
      <div
        className="flex flex-col gap-4 items-center justify-center"
        style={{ minHeight: "100vh" }}
      >
        <AuthIssue issue={issue} seconds={seconds} />
        <Button
          type="button"
          disabled={!!seconds}
          onClick={() => void session.refetch().catch(() => undefined)}
        >
          <FormattedMessage id="admin.auth.session.retry" />
        </Button>
        <Button variant="outline" type="button" loading={loading} onClick={() => void signOut()}>
          <FormattedMessage id="admin.auth.session.signOut" />
        </Button>
      </div>
    );
  }
  return (
    <>
      {issue && (
        <AuthIssue
          issue={issue}
          seconds={seconds}
          onClose={pageSession.dismiss}
          onReverify={() => void reverify()}
        />
      )}
      {children}
    </>
  );
}
