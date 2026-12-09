import * as z from 'zod'
import * as types from './types.js'


type definedNonNullAny = {};

export const isDefinedNonNullAny = (v: any): v is definedNonNullAny => v !== undefined && v !== null;

export const definedNonNullAnySchema = z.any().refine((v) => isDefinedNonNullAny(v));

export const LocaleCodeSchema: z.ZodType<types.LocaleCode, types.LocaleCode> = z.enum(types.LocaleCode);

export const ProjectLocaleOperationActionSchema: z.ZodType<types.ProjectLocaleOperationAction, types.ProjectLocaleOperationAction> = z.enum(types.ProjectLocaleOperationAction);

export const ProjectStatusSchema: z.ZodType<types.ProjectStatus, types.ProjectStatus> = z.enum(types.ProjectStatus);

export const ProjectUpdateOperationTypeSchema: z.ZodType<types.ProjectUpdateOperationType, types.ProjectUpdateOperationType> = z.enum(types.ProjectUpdateOperationType);

export function ProjectAddressUpdateInputSchema(): z.ZodType<types.ProjectAddressUpdateInput> {
  return z.object({
    addressLine1: z.string().nullish(),
    addressLine2: z.string().nullish(),
    administrativeArea: z.string().nullish(),
    city: z.string().nullish(),
    companyName: z.string().nullish(),
    countryCode: z.string(),
    postalCode: z.string().nullish()
  })
}

export function ProjectBrandUpdateInputSchema(): z.ZodType<types.ProjectBrandUpdateInput> {
  return z.object({
    coverImageId: z.string().nullish(),
    defaultLogoId: z.string().nullish(),
    primaryColor: z.string(),
    secondaryColor: z.string(),
    shortDescription: z.string().nullish(),
    slogan: z.string().nullish(),
    socialLinks: z.array(z.lazy(() => ProjectSocialLinkInputSchema())),
    squareLogoId: z.string().nullish()
  })
}

export function ProjectContactDetailsUpdateInputSchema(): z.ZodType<types.ProjectContactDetailsUpdateInput> {
  return z.object({
    email: z.string().email().nullish(),
    name: z.string(),
    phoneNumbers: z.array(z.string()),
    slug: z.string()
  })
}

export function ProjectCreateInputSchema(): z.ZodType<types.ProjectCreateInput> {
  return z.object({
    displayName: z.string(),
    email: z.string().email().nullish(),
    locales: z.array(LocaleCodeSchema),
    name: z.string(),
    organizationId: z.string(),
    status: ProjectStatusSchema.nullish(),
    timezone: z.string().nullish()
  })
}

export function ProjectDefaultsUpdateInputSchema(): z.ZodType<types.ProjectDefaultsUpdateInput> {
  return z.object({
    timezone: z.string()
  })
}

export function ProjectLocaleOperationInputSchema(): z.ZodType<types.ProjectLocaleOperationInput> {
  return z.object({
    action: ProjectLocaleOperationActionSchema,
    code: LocaleCodeSchema,
    isActive: z.boolean().nullish()
  })
}

export function ProjectSocialLinkInputSchema(): z.ZodType<types.ProjectSocialLinkInput> {
  return z.object({
    platform: z.string(),
    url: z.string()
  })
}

export function ProjectUpdateInputSchema(): z.ZodType<types.ProjectUpdateInput> {
  return z.object({
    address: z.lazy(() => ProjectAddressUpdateInputSchema().nullish()),
    brand: z.lazy(() => ProjectBrandUpdateInputSchema().nullish()),
    contactDetails: z.lazy(() => ProjectContactDetailsUpdateInputSchema().nullish()),
    defaults: z.lazy(() => ProjectDefaultsUpdateInputSchema().nullish()),
    locales: z.array(z.lazy(() => ProjectLocaleOperationInputSchema())).nullish()
  })
}
