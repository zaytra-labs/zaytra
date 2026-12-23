import { z } from "zod";
import type { UserError } from "@zaytra/service-runtime";
import { LOCALE_CODES } from "@zaytra/reference-data";

const supportedLocales = new Set<string>(LOCALE_CODES);

const localeSchema = z
  .string()
  .trim()
  .min(2, "Locale code must be at least 2 characters")
  .max(10, "Locale code must be at most 10 characters")
  .transform((locale, context) => {
    let normalized: string;
    try {
      normalized = new Intl.Locale(locale).toString();
    } catch {
      context.addIssue({ code: z.ZodIssueCode.custom, message: "Invalid locale code" });
      return z.NEVER;
    }
    if (!supportedLocales.has(normalized)) {
      context.addIssue({ code: z.ZodIssueCode.custom, message: "Unsupported locale code" });
      return z.NEVER;
    }
    return normalized;
  });

/**
 * Validation schema for profile update input
 */
export const userUpdateProfileInputSchema = z.object({
  firstName: z
    .string()
    .trim()
    .min(1, "First name must be at least 1 character")
    .max(100, "First name must be at most 100 characters")
    .optional(),
  lastName: z
    .string()
    .trim()
    .min(1, "Last name must be at least 1 character")
    .max(100, "Last name must be at most 100 characters")
    .optional(),
  locale: localeSchema.optional(),
  image: z.string().uuid("Invalid image ID").nullable().optional(),
});

export const userUpdateProfileParamsSchema = userUpdateProfileInputSchema
  .omit({ image: true })
  .extend({
    avatar: z
      .object({ fileId: z.string().uuid(), attachmentId: z.string().min(1).max(128) })
      .nullable()
      .optional(),
    userId: z.string().min(1, "User ID is required"),
  });

export type UserUpdateProfileInput = z.infer<typeof userUpdateProfileInputSchema>;

/**
 * Workflow script params
 */
export type UserUpdateProfileParams = z.infer<typeof userUpdateProfileParamsSchema>;

/**
 * Script result
 */
export interface UserUpdateProfileResult {
  userId?: string;
  userErrors: UserError[];
}
