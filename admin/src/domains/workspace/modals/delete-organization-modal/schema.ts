import { z } from "zod";

export function createDeleteOrganizationSchema(confirmationText: string) {
  return z.object({
    confirmation: z.string().refine((value) => value === confirmationText, {
      message: "admin.workspace.deleteOrganizationModal.pleaseTypeTheConfirmationText",
    }),
  });
}

export type DeleteOrganizationFormValues = z.infer<
  ReturnType<typeof createDeleteOrganizationSchema>
>;
