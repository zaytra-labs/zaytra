"use client";

import { usePathname } from "next/navigation";
import { ConfirmEmailChange, ForgotPassword, ResetPassword, VerifyEmail } from "@zaytra/auth/react";

/** The pages that links from Admin emails open, rendered by `@zaytra/auth`. */
export default function RecoveryPage() {
  const path = usePathname();
  switch (path) {
    case "/forgot-password":
      return <ForgotPassword />;
    case "/reset-password":
      return <ResetPassword />;
    case "/verify-email":
      return <VerifyEmail />;
    default:
      return <ConfirmEmailChange />;
  }
}
