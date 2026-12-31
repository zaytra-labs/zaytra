import { instantSchema } from "@zaytra/drizzle-query/validation";
import { z } from "zod";

// Admin and Ops share the platform MFA requirement. Ops keeps its own
// primary sign-in policy and short session lifetime.
export const instancePolicy = z
  .strictObject({
    name: z
      .string()
      .trim()
      .min(1)
      .max(100)
      .regex(/^[^\r\n]+$/),
    defaultLocale: z.enum(["en", "de"]),
    passwordSignIn: z.boolean(),
    requireMfa: z.boolean(),
    emailOtpSignIn: z.boolean(),
    socialSignIn: z.boolean(),
    sessionTtlSeconds: z.number().int().min(86400).max(2592000),
    refreshTtlSeconds: z.number().int().min(86400).max(2592000),
    registration: z.enum(["OPEN", "INVITE_ONLY", "CLOSED"]),
    maintenance: z.boolean(),
    banner: z.string().trim().max(512),
  })
  .refine(
    (value) =>
      (value.passwordSignIn || value.emailOtpSignIn) &&
      (!value.requireMfa || value.passwordSignIn) &&
      value.refreshTtlSeconds <= value.sessionTtlSeconds &&
      (!value.maintenance || !!value.banner),
  );
export const installedPolicy = z.strictObject({
  instance: z.string().min(1),
  revision: z.number().int().positive(),
  settings: instancePolicy,
});
export const noticeContent = z.strictObject({
  subject: z
    .string()
    .trim()
    .min(1)
    .max(160)
    .regex(/^[^\r\n]+$/),
  text: z.string().trim().min(1).max(8192),
  sendAt: instantSchema,
});
export const instanceNotice = z.strictObject({
  instance: z.string().min(1),
  id: z.uuid(),
  ...noticeContent.shape,
});
export type InstancePolicy = z.infer<typeof instancePolicy>;
export type InstalledPolicy = z.infer<typeof installedPolicy>;
export type InstanceNotice = z.infer<typeof instanceNotice>;

export const initialInstancePolicy: Readonly<InstancePolicy> = Object.freeze({
  name: "Zaytra",
  defaultLocale: "en",
  passwordSignIn: true,
  requireMfa: false,
  emailOtpSignIn: true,
  socialSignIn: true,
  sessionTtlSeconds: 604800,
  refreshTtlSeconds: 604800,
  registration: "OPEN",
  maintenance: false,
  banner: "",
});
