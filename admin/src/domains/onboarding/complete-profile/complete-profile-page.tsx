"use client";

import { useState, useCallback } from "react";
import { useRouter } from "next/navigation";
import { useUpdateProfile } from "@/domains/profile/hooks";
import { CompleteProfileForm } from "./components/complete-profile-form";
import type { CompleteProfileFormValues } from "../schemas/complete-profile.schema";

/**
 * Complete profile page for onboarding flow.
 * Users must fill in firstName and lastName before accessing the app.
 */
export default function CompleteProfilePage() {
  const router = useRouter();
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

        // Profile completed successfully, redirect to workspace
        router.replace("/workspace");
      } catch {
        setTransportError("admin.core.common.unexpectedError");
      }
    },
    [updateProfile, router],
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
