/**
 * @e2eScope Session
 * @e2e UI-ssdl — Return to the requested page after the sign-in
 * @e2e UI-ssun — Retry an unavailable sign-in service and report an unconfirmed sign-out
 */
"use client";

import { useEffect, type ReactNode } from "react";
import { useRouter, usePathname, useSearchParams } from "next/navigation";
import { useSession } from "../hooks/use-session";
import { safeReturnUrl } from "../protocol";

export function AuthGuard({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const { user, isLoading } = useSession();
  const login = pathname === "/sign-in" || pathname === "/sign-up";
  const recovery = ["/verify-email", "/reset-password", "/forgot-password"].includes(pathname);
  let destination: string | null = null;
  if (!isLoading && user && login) {
    const requested = safeReturnUrl(params.get("returnUrl"));
    destination =
      user.isProfileComplete || requested === "/confirm-email"
        ? requested
        : onboardingPath(requested);
  } else if (!isLoading && !user && !login && !recovery) {
    const requested = safeReturnUrl(pathname + (params.size ? "?" + params.toString() : ""));
    destination = "/sign-in?returnUrl=" + encodeURIComponent(requested);
  }
  useEffect(() => {
    if (destination) {
      router.replace(destination);
    }
  }, [destination, router]);
  return isLoading || destination ? null : children;
}

export function onboardingPath(returnUrl: string) {
  const path = "/onboarding/complete-profile";
  const requested = safeReturnUrl(returnUrl);
  return requested === "/workspace" || requested.startsWith("/onboarding/")
    ? path
    : path + "?returnUrl=" + encodeURIComponent(requested);
}
