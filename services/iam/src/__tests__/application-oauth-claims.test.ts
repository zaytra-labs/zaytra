import { describe, expect, it } from "@jest/globals";
import { createRealmOAuthClaimsPolicy } from "../auth/applicationOAuthClaims.js";
import { createApplicationOAuthClientPolicyMetadata } from "../auth/applicationOAuthPolicy.js";

const applicationId = "0190c0de-0000-7000-8000-000000000001";
const resource = "https://api.example.test";
const realmId = "0190c0de-0000-7000-8000-000000000002";
const policy = createRealmOAuthClaimsPolicy(
  { kind: "application", id: realmId, applicationId, organizationId: "org" },
  resource,
);
const metadata = createApplicationOAuthClientPolicyMetadata({
  applicationId,
  clientId: "web-client",
  resource,
});

function user(fields: Record<string, unknown>) {
  return {
    id: "user-1",
    realmId,
    applicationId,
    email: "olena@example.test",
    emailVerified: true,
    name: "Olena",
    createdAt: new Date(),
    updatedAt: new Date(),
    ...fields,
  };
}

function userInfo(fields: Record<string, unknown>, scopes: string[]) {
  return policy.customUserInfoClaims!({ user: user(fields), scopes, jwt: {} });
}

describe("application OAuth claims", () => {
  it("gives the confirmed phone with the profile scope", async () => {
    const claims = await userInfo({ phoneNumber: "+380671234567", phoneNumberVerified: true }, [
      "openid",
      "profile",
    ]);

    expect(claims).toEqual({
      phone_number: "+380671234567",
      phone_number_verified: true,
      given_name: null,
      family_name: null,
    });
  });

  it("gives the stored first and last name instead of splitting the display name", async () => {
    const profile = ["openid", "profile"];
    expect(await userInfo({ firstName: "Anna", lastName: null, name: "Anna" }, profile)).toEqual({
      given_name: "Anna",
      family_name: null,
    });
    expect(
      await userInfo(
        { firstName: "Mary Jane", lastName: "Van Der Berg", name: "Mary Jane Van Der Berg" },
        profile,
      ),
    ).toEqual({ given_name: "Mary Jane", family_name: "Van Der Berg" });
    expect(await userInfo({ firstName: "Anna" }, ["openid", "email"])).toEqual({});
  });

  it("gives no phone without the profile scope or for an unconfirmed phone", async () => {
    const withoutProfile = await userInfo(
      { phoneNumber: "+380671234567", phoneNumberVerified: true },
      ["openid", "email"],
    );
    const unconfirmed = await userInfo(
      { phoneNumber: "+380671234567", phoneNumberVerified: false },
      ["openid", "profile"],
    );

    expect(withoutProfile).toEqual({});
    expect(unconfirmed).toEqual({ given_name: null, family_name: null });
  });

  it("hides the technical email of a phone-only user and gives the phone", async () => {
    const claims = await userInfo(
      {
        email: "phone-380671234567@users.example.test",
        syntheticEmail: true,
        phoneNumber: "+380671234567",
        phoneNumberVerified: true,
      },
      ["openid", "profile", "email"],
    );
    const idToken = await policy.customIdTokenClaims!({
      user: user({
        syntheticEmail: true,
        phoneNumber: "+380671234567",
        phoneNumberVerified: true,
      }),
      scopes: ["openid", "profile", "email"],
      metadata,
    });

    expect(claims).toEqual({
      email: null,
      email_verified: null,
      phone_number: "+380671234567",
      phone_number_verified: true,
      given_name: null,
      family_name: null,
    });
    expect(idToken).toMatchObject({
      email: undefined,
      phone_number: "+380671234567",
      phone_number_verified: true,
    });
  });
});
