import { z } from "zod";
import { LocaleCode } from "@/graphql/types";

export const editProfileSchema = z.object({
  firstName: z.string(),
  lastName: z.string(),
  locale: z.enum(LocaleCode),
  avatar: z.object({ id: z.string(), url: z.string() }).nullable(),
});

export type EditProfileFormValues = z.infer<typeof editProfileSchema>;
