import type { Project } from "@zaytra/broker-contracts";
import { createDefinitionDataContract, type ContractVariable } from "./DefinitionDataSchema.js";

/**
 * `project` of every notification. Notifications builds it from the project profile when the
 * notification is materialized, so producers never send it and every template gets the same
 * contacts, address and brand.
 */
export interface ProjectEnvelope {
  id: string;
  displayName: string;
  defaultLocale: string;
  timezone: string;
  email: string | null;
  phone: string | null;
  address: {
    companyName: string | null;
    addressLine1: string | null;
    addressLine2: string | null;
    city: string | null;
    administrativeArea: string | null;
    postalCode: string | null;
    countryCode: string;
  } | null;
  brand: {
    primaryColor: string;
    secondaryColor: string;
    slogan: string | null;
  };
  socialLinks: Array<{ platform: string; url: string }>;
}

const optional = (
  path: string,
  type: ContractVariable["type"],
  description: string,
  example?: string,
): ContractVariable => ({ path, type, required: false, description, example });

export const PROJECT_ENVELOPE_VARIABLES: readonly ContractVariable[] = [
  {
    path: "project.id",
    type: "STRING",
    required: true,
    description: "Project identifier",
    example: "0192f6c4-7d1e-7a4b-9c3d-5e6f7a8b9c0d",
  },
  {
    path: "project.displayName",
    type: "STRING",
    required: true,
    description: "Project display name",
    example: "Northwind",
  },
  {
    path: "project.defaultLocale",
    type: "STRING",
    required: true,
    description: "Project default locale",
    example: "en",
  },
  {
    path: "project.timezone",
    type: "STRING",
    required: true,
    description: "IANA time zone dates are rendered in",
    example: "Europe/Kyiv",
  },
  optional("project.email", "EMAIL", "Project contact email", "hello@northwind.example"),
  optional("project.phone", "PHONE", "Primary project phone, E.164"),
  optional("project.address.companyName", "STRING", "Legal or company name", "Northwind LLC"),
  optional("project.address.addressLine1", "STRING", "Street address", "12 Khoryva St"),
  optional("project.address.addressLine2", "STRING", "Apartment, suite or unit", "Office 4"),
  optional("project.address.city", "STRING", "City", "Kyiv"),
  optional("project.address.administrativeArea", "STRING", "Region, state or province", "Kyiv"),
  optional("project.address.postalCode", "STRING", "Postal code", "04071"),
  {
    path: "project.address.countryCode",
    type: "STRING",
    required: false,
    description: "ISO 3166-1 alpha-2 country code of the business address",
    example: "UA",
  },
  {
    path: "project.brand.primaryColor",
    type: "STRING",
    required: true,
    description: "Primary brand color, #RRGGBB",
    example: "#1677FF",
  },
  {
    path: "project.brand.secondaryColor",
    type: "STRING",
    required: true,
    description: "Secondary brand color, #RRGGBB",
    example: "#101112",
  },
  optional("project.brand.slogan", "STRING", "Brand slogan", "Tea for every morning"),
  {
    path: "project.socialLinks",
    type: "ARRAY",
    required: true,
    description: "Social profiles in the project's order",
    children: [
      {
        path: "project.socialLinks.platform",
        type: "STRING",
        required: true,
        description: "Lowercase network key, e.g. facebook, instagram, telegram",
        example: "instagram",
      },
      {
        path: "project.socialLinks.url",
        type: "URL",
        required: true,
        description: "Profile URL",
        example: "https://instagram.com/northwind",
      },
    ],
  },
];

const envelopeContract = createDefinitionDataContract(PROJECT_ENVELOPE_VARIABLES);

/** A project that cannot send notifications; repeating the request does not change the answer. */
export class NotificationProjectUnavailableError extends Error {}

/** The `project` envelope from the project profile; an invalid profile is unavailable. */
export function toProjectEnvelope(profile: Project.ProjectProfile): ProjectEnvelope {
  const { address, brand } = profile;
  const envelope: ProjectEnvelope = {
    id: profile.id,
    displayName: profile.displayName,
    defaultLocale: profile.defaultLocale,
    timezone: profile.timezone,
    email: profile.email,
    phone: profile.phoneNumbers[0] ?? null,
    address: address
      ? {
          companyName: address.companyName,
          addressLine1: address.addressLine1,
          addressLine2: address.addressLine2,
          city: address.city,
          administrativeArea: address.administrativeArea,
          postalCode: address.postalCode,
          countryCode: address.countryCode,
        }
      : null,
    brand: {
      primaryColor: brand.primaryColor,
      secondaryColor: brand.secondaryColor,
      slogan: brand.slogan,
    },
    socialLinks: brand.socialLinks.map(({ platform, url }) => ({ platform, url })),
  };
  if (!envelopeContract.schema.safeParse({ project: envelope }).success) {
    throw new NotificationProjectUnavailableError("NOTIFICATION_PROJECT_PROFILE_INVALID");
  }
  return envelope;
}

/** The data a template renders: validated domain data with the `project` envelope attached. */
export function withProjectEnvelope(
  data: Record<string, unknown>,
  project: ProjectEnvelope,
): Record<string, unknown> {
  return { ...data, project };
}
