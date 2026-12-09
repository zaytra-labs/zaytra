import { z } from "zod";

export const PASSWORD_MIN_LENGTH = 8;

export function hasMinLength(value: string): boolean {
  return value.length >= PASSWORD_MIN_LENGTH;
}

export function hasMixedCase(value: string): boolean {
  return /[a-z]/.test(value) && /[A-Z]/.test(value);
}

export function hasDigit(value: string): boolean {
  return /[0-9]/.test(value);
}

export const changePasswordSchema = z
  .object({
    currentPassword: z
      .string()
      .min(1, "admin.profile.changePasswordModal.currentPasswordIsRequired"),
    newPassword: z
      .string()
      .min(1, "admin.profile.changePasswordModal.newPasswordIsRequired")
      .refine((value) => hasMinLength(value) && hasMixedCase(value) && hasDigit(value), {
        message: "admin.profile.changePasswordModal.pleaseMeetAllPasswordRequirements",
      }),
    confirmPassword: z
      .string()
      .min(1, "admin.profile.changePasswordModal.pleaseConfirmYourPassword"),
  })
  .refine((values) => values.newPassword === values.confirmPassword, {
    path: ["confirmPassword"],
    message: "admin.profile.changePasswordModal.passwordsDoNotMatch",
  });

export type ChangePasswordFormValues = z.infer<typeof changePasswordSchema>;
