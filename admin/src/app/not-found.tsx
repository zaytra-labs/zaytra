/**
 * @e2eScope Navigation
 * @e2e UI-n404 — Show the not-found page for an unknown address
 */
"use client";

// intlScope: "core"

import { useRouter } from "next/navigation";
import { LuArrowLeft, LuSearchX } from "react-icons/lu";
import { FormattedMessage } from "react-intl";
import { Button } from "zaytra/admin";
import { FullPageState } from "@/shared/components/full-page-state";

/** Address that no page of the Admin or the Ops console matches. */
export default function NotFound() {
  const router = useRouter();
  return (
    <FullPageState
      icon={<LuSearchX className="size-14" />}
      title={<FormattedMessage id="admin.core.notFoundPage.title" />}
      description={<FormattedMessage id="admin.core.notFoundPage.description" />}
      action={
        <Button type="button" onClick={() => router.back()}>
          <LuArrowLeft aria-hidden />
          <FormattedMessage id="admin.core.notFoundPage.back" />
        </Button>
      }
    />
  );
}
