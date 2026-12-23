"use client";

import { ZaytraAuthProvider } from "@zaytra/auth/react";
import { useRouter } from "next/navigation";
import { useMemo, type ReactNode } from "react";
import { useIntl } from "react-intl";
import { useAdminRuntimeConfig } from "@/runtime-config/provider";
import { BrandLogo } from "@/shared/components/brand-logo";
import { pageSession } from "../client";
import { authLocalization } from "../localization";
import { ADMIN_HOME } from "../protocol";

/**
 * Connects Admin to `@zaytra/auth`: the shared page session, Next.js navigation, the Admin
 * branding and catalogs. The provider also hosts the reverification dialog that account
 * changes open when IAM requires a recent sign-in.
 */
export function AdminAuthProvider({
  children,
  home = ADMIN_HOME,
}: {
  children: ReactNode;
  /** Where a sign-in without a return URL leads: the workspace, or the Ops start page. */
  home?: string;
}) {
  const router = useRouter();
  const { messages } = useIntl();
  const { branding } = useAdminRuntimeConfig();
  const localization = useMemo(() => authLocalization(messages), [messages]);
  return (
    <ZaytraAuthProvider
      client={pageSession}
      appName={branding.productName}
      logo={<BrandLogo size={32} noText />}
      navigate={(url) => router.push(url)}
      localization={localization}
      returnUrlParam="returnUrl"
      signInUrl="/sign-in"
      signUpUrl="/sign-up"
      forgotPasswordUrl="/forgot-password"
      accountUrl="/profile"
      afterSignInUrl={home}
      afterSignUpUrl={home}
      afterSignOutUrl="/sign-in"
    >
      {children}
    </ZaytraAuthProvider>
  );
}
