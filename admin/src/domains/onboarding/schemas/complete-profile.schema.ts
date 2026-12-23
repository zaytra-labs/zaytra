import { z } from "zod";

/**
 * Schema for complete profile form.
 * firstName and lastName are required to complete onboarding.
 */
export const completeProfileSchema = z.object({
  firstName: z
    .string()
    .trim()
    .min(1, "admin.auth.schemas.completeProfileSchema.firstNameIsRequired")
    .max(50, "admin.auth.schemas.completeProfileSchema.firstNameMustBe50CharactersOrLess"),
  lastName: z
    .string()
    .trim()
    .min(1, "admin.auth.schemas.completeProfileSchema.lastNameIsRequired")
    .max(50, "admin.auth.schemas.completeProfileSchema.lastNameMustBe50CharactersOrLess"),
});

export type CompleteProfileFormValues = z.infer<typeof completeProfileSchema>;
