import type { ApiProject, ApiProjectUpdateInput } from "@/graphql/types";
import type {
  ProjectDefaultsFormValues,
  ProjectSettingsFormValues,
  ProjectSettingsSection,
} from "../types";

const optionalValue = (value: string) => value.trim() || null;

export const normalizeProjectPhoneNumber = (value: string) => value.trim().replace(/[\s()-]/g, "");

export const mapProjectSettingsInput = (
  section: ProjectSettingsSection,
  values: ProjectSettingsFormValues,
  project: ApiProject,
): ApiProjectUpdateInput => {
  if (section === "contact") {
    return {
      contactDetails: {
        name: values.name.trim(),
        slug: values.slug.trim(),
        email: optionalValue(values.email),
        phoneNumbers: values.phoneNumbers
          .map(({ value }) => normalizeProjectPhoneNumber(value))
          .filter(Boolean),
      },
    };
  }

  if (section === "address") {
    return {
      address: {
        companyName: optionalValue(values.companyName),
        countryCode: values.countryCode,
        addressLine1: optionalValue(values.addressLine1),
        addressLine2: optionalValue(values.addressLine2),
        city: optionalValue(values.city),
        administrativeArea:
          optionalValue(values.administrativeArea) ?? project.address?.administrativeArea ?? null,
        postalCode: optionalValue(values.postalCode),
      },
    };
  }

  return {
    brand: {
      defaultLogoId: values.defaultLogoId,
      squareLogoId: values.squareLogoId,
      coverImageId: values.coverImageId,
      primaryColor: values.primaryColor,
      secondaryColor: values.secondaryColor,
      slogan: optionalValue(values.slogan),
      shortDescription: optionalValue(values.shortDescription),
      socialLinks: values.socialLinks
        .map(({ platform, url }) => ({
          platform: platform.trim(),
          url: url.trim(),
        }))
        .filter(({ platform, url }) => platform && url),
    },
  };
};

export const mapProjectDefaultsInput = (
  values: ProjectDefaultsFormValues,
): ApiProjectUpdateInput => ({
  defaults: {
    timezone: values.timezone,
  },
});
