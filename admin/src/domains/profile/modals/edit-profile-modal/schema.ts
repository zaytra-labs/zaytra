import { z } from "zod";
import { LocaleCode } from "@/graphql/types";

/** IAM can replace a stored name but not clear it. A profile without a name can stay without it. */
const nameSchema = (stored: string, required: string) =>
  z
    .string()
    .trim()
    .refine((name) => name !== "" || stored === "", required);

export function createEditProfileSchema(stored: { firstName: string; lastName: string }) {
  return z.object({
    firstName: nameSchema(
      stored.firstName,
      "admin.auth.schemas.completeProfileSchema.firstNameIsRequired",
    ),
    lastName: nameSchema(
      stored.lastName,
      "admin.auth.schemas.completeProfileSchema.lastNameIsRequired",
    ),
    locale: z.enum(LocaleCode),
    avatar: z.object({ id: z.string(), url: z.string() }).nullable(),
  });
}

export type EditProfileFormValues = z.infer<ReturnType<typeof createEditProfileSchema>>;
