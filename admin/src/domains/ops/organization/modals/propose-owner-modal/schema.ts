import { z } from "zod";

export const proposeOwnerSchema = z.object({
  recipientId: z.string().trim().min(1, "admin.ops.proposeOwner.recipientRequired"),
});

export type ProposeOwnerFormValues = z.infer<typeof proposeOwnerSchema>;
