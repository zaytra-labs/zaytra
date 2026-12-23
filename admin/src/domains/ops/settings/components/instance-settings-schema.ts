import { z } from "zod";

/** Mirrors `instancePolicy` of `@zaytra/service-config`, which Operations enforces. */
export const instanceSettingsSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1, "admin.ops.instanceSettings.nameRequired")
      .max(100, "admin.ops.instanceSettings.nameTooLong")
      .regex(/^[^\r\n]+$/, "admin.ops.instanceSettings.nameTooLong"),
    defaultLocale: z.enum(["en", "de"]),
    passwordSignIn: z.boolean(),
    requireMfa: z.boolean(),
    emailOtpSignIn: z.boolean(),
    socialSignIn: z.boolean(),
    sessionTtlSeconds: z.number(),
    refreshTtlSeconds: z.number(),
    registration: z.enum(["OPEN", "INVITE_ONLY", "CLOSED"]),
  })
  .superRefine((value, context) => {
    if (value.requireMfa && !value.passwordSignIn) {
      context.addIssue({
        code: "custom",
        path: ["requireMfa"],
        message: "admin.ops.instanceSettings.passwordRequired",
      });
    }
    if (!value.passwordSignIn && !value.emailOtpSignIn) {
      context.addIssue({
        code: "custom",
        path: ["emailOtpSignIn"],
        message: "admin.ops.instanceSettings.signInRequired",
      });
    }
    if (value.refreshTtlSeconds > value.sessionTtlSeconds) {
      context.addIssue({
        code: "custom",
        path: ["refreshTtlSeconds"],
        message: "admin.ops.instanceSettings.refreshTooLong",
      });
    }
  });

export type InstanceSettingsFormValues = z.infer<typeof instanceSettingsSchema>;
