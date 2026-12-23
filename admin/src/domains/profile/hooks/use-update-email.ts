"use client";

import { useSession } from "@/domains/auth";
import { pageSession } from "@/domains/auth/client";

export function useUpdateEmail() {
  const { refetch } = useSession();
  const updateEmail = async (newEmail: string, currentPassword: string) => {
    const result = await pageSession.account("email/change", { newEmail, currentPassword });
    if (result.status === "email_changed") {
      await refetch().catch(() => undefined);
    }
    return result;
  };
  return { updateEmail };
}
