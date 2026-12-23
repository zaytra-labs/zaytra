import { z } from "zod";

export function createProfileSchema(codes: readonly string[]) {
  return z.object({
    code: z
      .string()
      .trim()
      .regex(/^[a-z][a-z0-9_-]{0,62}$/, "admin.ops.createProfile.codeInvalid")
      .refine((code) => !codes.includes(code), "admin.ops.createProfile.codeTaken"),
  });
}

export type CreateProfileFormValues = z.infer<ReturnType<typeof createProfileSchema>>;
