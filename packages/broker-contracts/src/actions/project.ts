/**
 * Contracts for the project bounded context.
 */

export const ProjectProfileActions = {
  getProjectProfile: "project.getProjectProfile",
} as const;

export interface GetProjectProfileParams {
  projectId: string;
}

/**
 * Public face of an active project: contacts, business address and brand, as notifications and
 * other renderers show them to people outside the project.
 */
export interface ProjectProfile {
  id: string;
  organizationId: string;
  displayName: string;
  /** IANA time zone. */
  timezone: string;
  defaultLocale: string;
  /** Active locale codes. */
  locales: readonly string[];
  email: string | null;
  /** E.164 phone numbers in the order the project keeps them. */
  phoneNumbers: readonly string[];
  address: ProjectProfileAddress | null;
  brand: ProjectProfileBrand;
}

export interface ProjectProfileAddress {
  companyName: string | null;
  /** ISO 3166-1 alpha-2. */
  countryCode: string;
  addressLine1: string | null;
  addressLine2: string | null;
  city: string | null;
  administrativeArea: string | null;
  postalCode: string | null;
}

export interface ProjectProfileBrand {
  /** `#RRGGBB`. */
  primaryColor: string;
  /** `#RRGGBB`. */
  secondaryColor: string;
  slogan: string | null;
  shortDescription: string | null;
  /** Social profiles in the project's order; `platform` is a lowercase network key. */
  socialLinks: ReadonlyArray<{ platform: string; url: string }>;
}

export interface GetProjectProfileResult {
  /** Null when the project does not exist, is deleted or inactive. */
  profile: ProjectProfile | null;
}
