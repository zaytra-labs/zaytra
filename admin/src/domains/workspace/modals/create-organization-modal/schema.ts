import { z } from "zod";

export const createOrganizationSchema = z.object({
  displayName: z
    .string()
    .trim()
    .min(1, "admin.workspace.createOrganizationModal.organizationNameIsRequired")
    .min(2, "admin.workspace.createOrganizationModal.nameMustBeAtLeast2Characters"),
  name: z
    .string()
    .min(1, "admin.workspace.createOrganizationModal.slugIsRequired")
    .min(2, "admin.workspace.createOrganizationModal.slugMustBeAtLeast2Characters")
    .regex(
      /^[a-z0-9-]+$/,
      "admin.workspace.createOrganizationModal.slugCanOnlyContainLowercaseLettersNumbers",
    ),
});

export type CreateOrganizationFormValues = z.infer<typeof createOrganizationSchema>;
