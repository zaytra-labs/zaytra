import { z } from "zod";

export const inviteOwnerSchema = z.object({
  email: z.string().trim().email("admin.ops.inviteOwner.emailInvalid"),
  handle: z
    .string()
    .trim()
    .regex(/^[a-z0-9](?:[a-z0-9-]{1,62}[a-z0-9])$/, "admin.ops.inviteOwner.handleInvalid"),
  displayName: z.string().trim().min(1, "admin.ops.inviteOwner.displayNameRequired").max(256),
  profileCode: z.string().min(1, "admin.ops.inviteOwner.profileRequired"),
});

export type InviteOwnerFormValues = z.infer<typeof inviteOwnerSchema>;
