import { z } from "zod";

export function createChangeEmailSchema(currentEmail: string) {
  return z.object({
    currentPassword: z
      .string()
      .min(1, "admin.profile.changePasswordModal.currentPasswordIsRequired"),
    newEmail: z
      .string()
      .trim()
      .min(1, "admin.profile.changeEmailModal.emailIsRequired")
      .regex(
        /^[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}$/i,
        "admin.profile.changeEmailModal.invalidEmailAddress",
      )
      .refine((value) => value !== currentEmail, {
        message: "admin.profile.changeEmailModal.newEmailMustBeDifferent",
      }),
  });
}

export type ChangeEmailFormValues = z.infer<ReturnType<typeof createChangeEmailSchema>>;
