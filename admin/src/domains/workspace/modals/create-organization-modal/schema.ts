import { z } from "zod";
import { editOrganizationSchema } from "../edit-organization-modal/schema";

export const createOrganizationSchema = z.object({
  displayName: z
    .string()
    .trim()
    .min(1, "admin.workspace.createOrganizationModal.organizationNameIsRequired")
    .min(2, "admin.workspace.createOrganizationModal.nameMustBeAtLeast2Characters"),
  name: editOrganizationSchema.shape.slug,
});

export type CreateOrganizationFormValues = z.infer<typeof createOrganizationSchema>;
