"use client";

import { pageSession } from "@/domains/auth/client";

export function useUpdatePassword() {
  return {
    updatePassword: (currentPassword: string, newPassword: string) =>
      pageSession.account("password/change", { currentPassword, newPassword }),
    setPassword: (newPassword: string) => pageSession.account("password/set", { newPassword }),
  };
}
