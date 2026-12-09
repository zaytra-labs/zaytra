import { z } from "zod";

export const editOrganizationSchema = z.object({
  displayName: z
    .string()
    .trim()
    .min(1, "admin.workspace.editOrganizationModal.displayNameIsRequired")
    .max(256, "admin.workspace.editOrganizationModal.displayNameMustBeAtMost256Characters"),
  slug: z
    .string()
    .min(1, "admin.workspace.editOrganizationModal.slugIsRequired")
    .min(3, "admin.workspace.editOrganizationModal.slugMustBeAtLeast3Characters")
    .max(64, "admin.workspace.editOrganizationModal.slugMustBeAtMost64Characters")
    .regex(
      /^[a-z0-9]+(-[a-z0-9]+)*$/,
      "admin.workspace.editOrganizationModal.onlyLowercaseLettersNumbersAndHyphensCanno",
    ),
  logo: z.object({ id: z.string(), url: z.string() }).nullable(),
});

export type EditOrganizationFormValues = z.infer<typeof editOrganizationSchema>;
