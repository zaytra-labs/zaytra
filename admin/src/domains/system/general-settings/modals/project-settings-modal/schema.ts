import { z } from "zod";
import { normalizeProjectPhoneNumber } from "../../mappers";
import type { ProjectSettingsFormValues, ProjectSettingsSection } from "../../types";

const PHONE_PATTERN = /^\+[1-9][0-9]{1,14}$/;

const requiredText = (message: string, required: boolean) =>
  required ? z.string().trim().min(1, message) : z.string();

/** The schema depends on the modal mode: only fields of the open section are required. */
export const createProjectSettingsSchema = (
  section: ProjectSettingsSection,
): z.ZodType<ProjectSettingsFormValues, ProjectSettingsFormValues> =>
  z.object({
    name: requiredText("admin.system.projectSettings.projectName.required", section === "contact"),
    slug: requiredText("admin.system.projectSettings.projectSlug.required", section === "contact"),
    email: z.string(),
    phoneNumbers: z.array(
      z.object({
        value: z
          .string()
          .refine(
            (value) => !value || PHONE_PATTERN.test(normalizeProjectPhoneNumber(value)),
            "admin.system.projectSettings.phone.invalid",
          ),
      }),
    ),
    companyName: z.string(),
    countryCode: z.string(),
    addressLine1: z.string(),
    addressLine2: z.string(),
    city: z.string(),
    administrativeArea: z.string(),
    postalCode: z.string(),
    primaryColor: requiredText(
      "admin.system.projectSettings.primaryColor.required",
      section === "brand",
    ),
    secondaryColor: requiredText(
      "admin.system.projectSettings.secondaryColor.required",
      section === "brand",
    ),
    slogan: z.string(),
    shortDescription: z.string(),
    socialLinks: z.array(
      z.object({
        platform: z.string(),
        url: z
          .string()
          .refine(
            (value) => !value || URL.canParse(value),
            "admin.system.projectSettings.socialUrl.invalid",
          ),
      }),
    ),
    defaultLogoId: z.string().nullable(),
    defaultLogoUrl: z.string().nullable(),
    squareLogoId: z.string().nullable(),
    squareLogoUrl: z.string().nullable(),
    coverImageId: z.string().nullable(),
    coverImageUrl: z.string().nullable(),
  });
