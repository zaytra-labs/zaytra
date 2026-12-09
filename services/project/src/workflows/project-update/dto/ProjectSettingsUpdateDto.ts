import { E164_PATTERN } from "@zaytra/phone";
import { z } from "zod";
import type { UserError } from "@zaytra/service-runtime";
import { LocaleCodeEnum } from "../../../repositories/models/index.js";
import { timezoneSchema } from "../../../scripts/shared/timezoneSchema.js";
import { projectNameSchema } from "../../../scripts/project/dto/ProjectCreateDto.js";
import type { Project } from "../../../repositories/index.js";

const contextSchema = z.object({
  projectId: z.string().uuid("Invalid project ID"),
  organizationId: z.string().uuid("Invalid organization ID"),
});

const nullableTrimmedString = (max: number) => z.string().trim().min(1).max(max).nullable();

export const projectContactDetailsUpdateSchema = contextSchema.extend({
  name: z.string().trim().min(1).max(255),
  slug: projectNameSchema,
  email: z.string().trim().email("Invalid email format").nullable(),
  phoneNumbers: z
    .array(z.string().trim().regex(E164_PATTERN, "Phone number must use E.164 format"))
    .max(20)
    .refine(
      (phoneNumbers) => new Set(phoneNumbers).size === phoneNumbers.length,
      "Phone numbers must be unique",
    ),
});

export const projectAddressUpdateSchema = contextSchema.extend({
  companyName: nullableTrimmedString(255),
  countryCode: z.string().regex(/^[A-Z]{2}$/, "Invalid ISO country code"),
  addressLine1: nullableTrimmedString(255),
  addressLine2: nullableTrimmedString(255),
  city: nullableTrimmedString(128),
  administrativeArea: nullableTrimmedString(128),
  postalCode: nullableTrimmedString(32),
});

const projectSocialLinkSchema = z.object({
  platform: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z][a-z0-9_-]{0,31}$/, "Invalid social platform code"),
  url: z
    .string()
    .trim()
    .url("Invalid social URL")
    .refine((url) => /^https?:\/\//i.test(url), "Social URL must use HTTP(S)"),
});

export const projectBrandUpdateSchema = contextSchema
  .extend({
    defaultLogoMediaId: z.string().uuid().nullable(),
    squareLogoMediaId: z.string().uuid().nullable(),
    coverImageMediaId: z.string().uuid().nullable(),
    primaryColor: z.string().regex(/^#[0-9A-Fa-f]{6}$/, "Invalid primary color"),
    secondaryColor: z.string().regex(/^#[0-9A-Fa-f]{6}$/, "Invalid secondary color"),
    slogan: nullableTrimmedString(255),
    shortDescription: nullableTrimmedString(500),
    socialLinks: z.array(projectSocialLinkSchema).max(20),
  })
  .refine(
    ({ socialLinks }) =>
      new Set(socialLinks.map(({ platform }) => platform)).size === socialLinks.length,
    { message: "Social platforms must be unique", path: ["socialLinks"] },
  );

export const projectDefaultsUpdateSchema = contextSchema.extend({
  timezone: timezoneSchema,
});

export const projectLocaleCreateSchema = z.object({
  code: z.nativeEnum(LocaleCodeEnum),
  isActive: z.boolean(),
});

export const projectLocaleDeleteSchema = z.object({
  code: z.nativeEnum(LocaleCodeEnum),
});

export const projectLocaleSetDefaultSchema = projectLocaleDeleteSchema;

export const projectLocaleSetActiveSchema = projectLocaleCreateSchema;

export type ProjectContactDetailsUpdateParams = z.infer<typeof projectContactDetailsUpdateSchema>;
export type ProjectAddressUpdateParams = z.infer<typeof projectAddressUpdateSchema>;
export type ProjectBrandUpdateParams = z.infer<typeof projectBrandUpdateSchema>;
export type ProjectDefaultsUpdateParams = z.infer<typeof projectDefaultsUpdateSchema>;

export interface ProjectSettingsMutationContext {
  readonly projectId: string;
  readonly organizationId: string;
}

export interface ProjectSettingsUpdateResult {
  readonly project: Project | null;
  readonly userErrors: readonly UserError[];
}
