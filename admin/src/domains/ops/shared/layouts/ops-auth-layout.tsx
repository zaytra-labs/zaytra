"use client";

import { useEffect, type ReactNode } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { pageSession } from "@/domains/auth/client";
import { safeReturnUrl } from "@/domains/auth/protocol";
import { SplitScreen } from "@/shared/components/split-screen";
import { usePageSessionView } from "../session/operator-session";

const styles = {
  content: "w-full max-w-100",
};

/** Ops sign-in. A signed-in operator continues to the requested console page. */
export function OpsAuthLayout({ children }: { children?: ReactNode }) {
  const view = usePageSessionView();
  const router = useRouter();
  const params = useSearchParams();
  useEffect(() => {
    // Reaching sign-in completes a sign-out or an account switch from another tab.
    if (view.notice) {
      pageSession.acknowledge();
    }
  }, [view.notice]);
  useEffect(() => {
    if (view.status === "signed-in") {
      const target = safeReturnUrl(params.get("returnUrl"));
      router.replace(target === "/workspace" ? "/organizations" : target);
    }
  }, [params, router, view.status]);
  return (
    <SplitScreen>
      <div className={styles.content}>{view.status === "signed-in" ? null : children}</div>
    </SplitScreen>
  );
}
