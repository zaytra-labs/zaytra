/**
 * @e2eScope Sign-up
 * @e2e UI-obrd — Ask a new user for a valid name before any other page opens
 */
"use client";

import { useState, useCallback } from "react";
import { safeReturnUrl } from "@/domains/auth/protocol";
import { useRouter, useSearchParams } from "next/navigation";
import { useUpdateProfile } from "@/domains/profile/hooks";
import { CompleteProfileForm } from "./components/complete-profile-form";
import type { CompleteProfileFormValues } from "../schemas/complete-profile.schema";

/**
 * Complete profile page for onboarding flow.
 * Users must fill in firstName and lastName before accessing the app.
 */
export default function CompleteProfilePage() {
  const router = useRouter();
  const params = useSearchParams();
  const { updateProfile, loading } = useUpdateProfile();
  const [globalErrors, setGlobalErrors] = useState<string[]>([]);
  const [transportError, setTransportError] = useState<string | null>(null);

  const handleSubmit = useCallback(
    async (values: CompleteProfileFormValues) => {
      setGlobalErrors([]);
      setTransportError(null);

      try {
        const result = await updateProfile({
          firstName: values.firstName,
          lastName: values.lastName,
        });

        if (result.userErrors.length > 0) {
          setGlobalErrors(result.userErrors.map(({ message }) => message));
          return;
        }

        router.replace(safeReturnUrl(params.get("returnUrl")));
      } catch {
        setTransportError("admin.core.common.unexpectedError");
      }
    },
    [updateProfile, router, params],
  );

  return (
    <CompleteProfileForm
      onSubmit={handleSubmit}
      isLoading={loading}
      globalErrors={globalErrors}
      transportError={transportError}
    />
  );
}
