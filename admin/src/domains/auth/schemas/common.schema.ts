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
  .min(1, "admin.auth.schemas.commonSchema.passwordIsRequired")
  .max(128, "admin.auth.schemas.commonSchema.passwordMustBe128CharactersOrLess");

/**
 * Password validation schema.
 * Enforces minimum 8 characters and complexity requirements.
 */
export const passwordSchema = z
  .string()
  .min(1, "admin.auth.schemas.commonSchema.passwordIsRequired")
  .min(8, "admin.auth.schemas.commonSchema.passwordMustBeAtLeast8Characters")
  .max(128, "admin.auth.schemas.commonSchema.passwordMustBe128CharactersOrLess")
  .regex(/[A-Z]/, "admin.auth.schemas.commonSchema.passwordMustContainAnUppercaseLetter")
  .regex(/[a-z]/, "admin.auth.schemas.commonSchema.passwordMustContainALowercaseLetter")
  .regex(/[0-9]/, "admin.auth.schemas.commonSchema.passwordMustContainANumber")
  .regex(
    /[!@#$%^&*(),.?":{}|<>]/,
    "admin.auth.schemas.commonSchema.passwordMustContainASpecialCharacter",
  );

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
