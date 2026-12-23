import { z } from "zod";

export const projectIdentitySchema = z
  .object({
    name: z
      .string()
      .min(3)
      .max(63)
      .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
    displayName: z.string().trim().min(1).max(255),
  })
  .strict();
