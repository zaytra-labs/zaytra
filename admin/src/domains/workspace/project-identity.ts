import { z } from "zod";
import { createIdentityNameSchema } from "@/shared/components/identity-fields";

const invalidSlug = "admin.core.projectIdentity.invalidSlug";

export const projectIdentitySchema = z.object({
  displayName: createIdentityNameSchema().max(255, "admin.core.projectIdentity.nameTooLong"),
  name: z
    .string()
    .min(3, invalidSlug)
    .max(63, invalidSlug)
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, invalidSlug),
});

export type ProjectIdentity = z.infer<typeof projectIdentitySchema>;
