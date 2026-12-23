import { CREDENTIAL_PASSWORD_POLICY, PLATFORM_PASSWORD_POLICY } from "../password-policy";
import { z } from "zod";

/**
 * Common validation schemas shared across auth forms.
 * These provide consistent validation rules for email and password fields.
 */

/**
 * Email validation schema.
 * Enforces proper email format and length constraints.
 */
export const emailSchema = z
  .string()
  .min(1, "admin.auth.schemas.commonSchema.emailIsRequired")
  .email("admin.auth.schemas.commonSchema.pleaseEnterAValidEmailAddress")
  .max(255, "admin.auth.schemas.commonSchema.emailMustBe255CharactersOrLess");

/**
 * Existing credential accepted by sign-in forms. Password complexity is a creation-time policy;
 * applying it during sign-in can lock out credentials created under an earlier policy.
 */
export const credentialPasswordSchema = z
  .string()
  .min(CREDENTIAL_PASSWORD_POLICY.minLength, "admin.auth.schemas.commonSchema.passwordIsRequired")
  .max(CREDENTIAL_PASSWORD_POLICY.maxLength, "admin.auth.schemas.commonSchema.passwordTooLong");

/** Registration and password changes use IAM's platform policy. */
export const passwordSchema = z
  .string()
  .min(1, "admin.auth.schemas.commonSchema.passwordIsRequired")
  .min(PLATFORM_PASSWORD_POLICY.minLength, "admin.auth.schemas.commonSchema.passwordTooShort")
  .max(PLATFORM_PASSWORD_POLICY.maxLength, "admin.auth.schemas.commonSchema.passwordTooLong");

/**
 * Password confirmation schema.
 * Use with refine to validate password match.
 */
export const confirmPasswordSchema = z
  .string()
  .min(1, "admin.auth.schemas.commonSchema.pleaseConfirmYourPassword");

/**
 * Creates a schema for password with confirmation.
 * Use this for sign-up forms where password confirmation is required.
 */
export const passwordWithConfirmSchema = z
  .object({
    password: passwordSchema,
    confirmPassword: confirmPasswordSchema,
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: "admin.auth.schemas.commonSchema.passwordsDoNotMatch",
    path: ["confirmPassword"],
  });
