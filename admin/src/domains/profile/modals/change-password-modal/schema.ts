import { z } from "zod";

import { credentialPasswordSchema, passwordSchema } from "@/domains/auth/schemas/common.schema";
import type { IChangePasswordModalPayload } from "../../modals";

export const createPasswordSchema = (action: IChangePasswordModalPayload["action"]) =>
  z
    .object({
      currentPassword: action === "change" ? credentialPasswordSchema : z.string(),
      newPassword: passwordSchema,
      confirmPassword: z
        .string()
        .min(1, "admin.profile.changePasswordModal.pleaseConfirmYourPassword"),
    })
    .refine((values) => values.newPassword === values.confirmPassword, {
      path: ["confirmPassword"],
      message: "admin.profile.changePasswordModal.passwordsDoNotMatch",
    });

export type PasswordFormValues = z.infer<ReturnType<typeof createPasswordSchema>>;
