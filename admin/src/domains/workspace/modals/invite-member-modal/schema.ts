import { z } from "zod";

export const inviteMemberSchema = z.object({
  email: z
    .string()
    .trim()
    .min(1, "admin.workspace.inviteMemberModal.emailIsRequired")
    .regex(
      /^[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}$/i,
      "admin.workspace.inviteMemberModal.invalidEmailAddress",
    ),
  roleId: z.string().min(1, "admin.workspace.inviteMemberModal.pleaseSelectARole"),
});

export type InviteMemberFormValues = z.infer<typeof inviteMemberSchema>;
