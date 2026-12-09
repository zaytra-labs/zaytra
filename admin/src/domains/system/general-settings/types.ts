export type ProjectSettingsSection = "contact" | "address" | "brand";

export interface ProjectSettingsFormValues {
  name: string;
  slug: string;
  email: string;
  phoneNumbers: Array<{ value: string }>;
  companyName: string;
  countryCode: string;
  addressLine1: string;
  addressLine2: string;
  city: string;
  administrativeArea: string;
  postalCode: string;
  primaryColor: string;
  secondaryColor: string;
  slogan: string;
  shortDescription: string;
  socialLinks: Array<{ platform: string; url: string }>;
  defaultLogoId: string | null;
  defaultLogoUrl: string | null;
  squareLogoId: string | null;
  squareLogoUrl: string | null;
  coverImageId: string | null;
  coverImageUrl: string | null;
}

export interface ProjectDefaultsFormValues {
  timezone: string;
}
