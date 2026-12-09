import type { Project } from "@zaytra/broker-contracts";
import { NotificationProjectUnavailableError, toProjectEnvelope } from "../ProjectEnvelope.js";

const profile: Project.ProjectProfile = {
  id: "0192f6c4-7d1e-7a4b-9c3d-5e6f7a8b9c0d",
  organizationId: "0192f6c4-7d1e-7a4b-9c3d-5e6f7a8b9c0e",
  displayName: "Northwind",
  timezone: "Europe/Kyiv",
  defaultLocale: "uk",
  locales: ["uk", "en"],
  email: "hello@northwind.example",
  phoneNumbers: ["+380671234567", "+380441234567"],
  address: {
    companyName: null,
    countryCode: "UA",
    addressLine1: "12 Khoryva St",
    addressLine2: null,
    city: "Kyiv",
    administrativeArea: null,
    postalCode: "04071",
  },
  brand: {
    primaryColor: "#1677FF",
    secondaryColor: "#101112",
    slogan: null,
    shortDescription: null,
    socialLinks: [{ platform: "instagram", url: "https://instagram.com/northwind" }],
  },
};

describe("toProjectEnvelope", () => {
  it("builds the project envelope from the profile (SC-nd3b)", () => {
    expect(toProjectEnvelope(profile)).toEqual({
      id: profile.id,
      displayName: "Northwind",
      defaultLocale: "uk",
      timezone: "Europe/Kyiv",
      email: "hello@northwind.example",
      phone: "+380671234567",
      address: {
        companyName: null,
        addressLine1: "12 Khoryva St",
        addressLine2: null,
        city: "Kyiv",
        administrativeArea: null,
        postalCode: "04071",
        countryCode: "UA",
      },
      brand: { primaryColor: "#1677FF", secondaryColor: "#101112", slogan: null },
      socialLinks: [{ platform: "instagram", url: "https://instagram.com/northwind" }],
    });
  });

  it("treats a profile that cannot be shown as unavailable", () => {
    expect(() =>
      toProjectEnvelope({
        ...profile,
        brand: {
          ...profile.brand,
          socialLinks: [{ platform: "instagram", url: "javascript:alert(1)" }],
        },
      }),
    ).toThrow(NotificationProjectUnavailableError);
  });
});
