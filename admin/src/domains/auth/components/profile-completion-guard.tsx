"use client";

import { useEffect } from "react";
import { onboardingPath } from "./auth-guard";
import { useRouter, usePathname } from "next/navigation";
import { useSession } from "../hooks";
import { Spinner, cn } from "zaytra/admin";

const styles = {
  loading: "h-screen w-screen bg-muted",
};

interface ProfileCompletionGuardProps {
  children: React.ReactNode;
}

/** Paths that are accessible without completing profile */
const ALLOWED_PATHS = ["/onboarding", "/sign-out"];

/**
 * Profile completion guard component.
 *
 * Ensures users complete their profile (firstName, lastName) before accessing the app.
 * Redirects users with incomplete profiles to the onboarding flow.
 *
 * Features:
 * - Checks isProfileComplete flag from user data
 * - Allows access to onboarding and sign-out routes
 * - Blocks access to all other protected routes until profile is complete
 */
export function ProfileCompletionGuard({ children }: ProfileCompletionGuardProps) {
  const router = useRouter();
  const pathname = usePathname();
  const { user, isLoading } = useSession();

  const isAllowedPath = ALLOWED_PATHS.some(
    (path) => pathname === path || pathname?.startsWith(`${path}/`),
  );

  // Only show loading on initial load (no cached user data yet)
  const isInitialLoading = isLoading && user === null;

  const needsOnboarding = user && !user.isProfileComplete;

  useEffect(() => {
    // Wait for initial load to complete before redirecting
    if (isInitialLoading || !user) {
      return;
    }

    // Redirect to onboarding if profile is incomplete and not on allowed path
    if (needsOnboarding && !isAllowedPath) {
      router.replace(onboardingPath(pathname + window.location.search));
    }
  }, [user, isInitialLoading, needsOnboarding, isAllowedPath, pathname, router]);

  // Show loading state only during initial load
  if (isInitialLoading) {
    return (
      <div className={cn("flex items-center justify-center", styles.loading)}>
        <Spinner className="size-8 text-muted-foreground" />
      </div>
    );
  }

  // Don't render content if profile needs completion and not on allowed path
  if (needsOnboarding && !isAllowedPath) {
    return null;
  }

  return <>{children}</>;
}
