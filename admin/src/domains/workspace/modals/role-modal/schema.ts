import { z } from "zod";
import { Action } from "@/graphql/types";

const identifierSchema = z
  .string()
  .min(1, "admin.workspace.roleModal.roleIdentifierIsRequired")
  .min(2, "admin.workspace.roleModal.identifierMustBeAtLeast2Characters")
  .regex(/^[a-z0-9-]+$/, "admin.workspace.roleModal.onlyLowercaseLettersNumbersAndHyphensAllow");

/** The role identifier is validated only on create: in edit/view it is not editable */
export function createRoleSchema(isCreateMode: boolean) {
  return z.object({
    displayName: z
      .string()
      .trim()
      .min(1, "admin.workspace.roleModal.displayNameIsRequired")
      .min(2, "admin.workspace.roleModal.displayNameMustBeAtLeast2Characters")
      .max(50, "admin.workspace.roleModal.displayNameMustBeLessThan50Characters"),
    name: isCreateMode ? identifierSchema : z.string(),
    description: z
      .string()
      .trim()
      .min(1, "admin.workspace.roleModal.descriptionIsRequired")
      .max(200, "admin.workspace.roleModal.descriptionMustBeLessThan200Characters"),
    permissions: z.array(
      z.object({
        resource: z.string(),
        action: z.enum(Action).nullable(),
      }),
    ),
  });
}

export type RoleFormValues = z.infer<ReturnType<typeof createRoleSchema>>;
