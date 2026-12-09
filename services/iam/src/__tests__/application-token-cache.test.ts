import { jest } from "@jest/globals";
import { exportJWK, generateKeyPair, SignJWT } from "jose";
import { ApplicationTokenValidationService } from "../services/ApplicationTokenValidationService.js";
import type { ApplicationTokenValidationRepository } from "../repositories/ApplicationTokenValidationRepository.js";

async function fixture() {
  let current = Date.parse("2026-01-01T00:00:00.800Z");
  const applicationId = "018f8f6d-7980-7000-9000-000000000001";
  const audience = `urn:zaytra:application:${applicationId}`;
  const issuer = `https://iam.example.test/auth/applications/${applicationId}`;
  const { publicKey, privateKey } = await generateKeyPair("EdDSA");
  const state = {
    applicationExists: true,
    realmEnabled: true,
    resource: audience,
    applicationDeleted: false,
    organizationDeleted: false,
    clientExists: true,
    clientActive: true,
    clientResource: audience,
    userExists: true,
    userActive: true,
    sessionExists: true,
    sessionExpiresAt: new Date(current + 3_600_000),
    tokenFamilyActive: true,
  };
  const readLiveState = jest.fn(async () => state);
  const repository = {
    findSigningKey: jest.fn(async () => ({
      id: "key",
      publicKey: JSON.stringify(await exportJWK(publicKey)),
    })),
    readLiveState,
  } as unknown as ApplicationTokenValidationRepository;
  const service = new ApplicationTokenValidationService(
    repository,
    { subscribe: () => () => {} } as never,
    "https://iam.example.test",
    { error: jest.fn() } as never,
    () => new Date(current),
  );
  const token = await new SignJWT({
    application_id: applicationId,
    actor_type: "application_user",
    client_id: "client",
    azp: "client",
    sid: "session",
    token_family_id: "family",
    scope: "openid",
  })
    .setProtectedHeader({ alg: "EdDSA", kid: "key" })
    .setIssuer(issuer)
    .setAudience(audience)
    .setSubject("application-user")
    .setIssuedAt(Math.floor(current / 1000))
    .setExpirationTime(Math.floor(current / 1000) + 3600)
    .sign(privateKey);
  const validate = () =>
    service.validateAccessToken({
      token,
      expectedApplicationId: applicationId,
      expectedAudience: audience,
    });
  return {
    service,
    validate,
    readLiveState,
    state,
    now: () => current,
    advance: (ms: number) => {
      current += ms;
    },
  };
}

describe("Application token cache leases", () => {
  it("reuses a fresh validation and renews it before whole-second context signing expires", async () => {
    const f = await fixture();
    try {
      const first = await f.validate();
      expect(first.active).toBe(true);
      f.advance(10_000);
      expect(await f.validate()).toBe(first);
      f.advance(19_800);
      expect(Math.floor(first.cacheUntil.getTime() / 1000)).toBe(Math.floor(f.now() / 1000));
      const refreshed = await f.validate();
      expect(refreshed.active).toBe(true);
      expect(refreshed.cacheUntil.getTime()).toBeGreaterThan(first.cacheUntil.getTime());
      expect(f.readLiveState).toHaveBeenCalledTimes(2);
    } finally {
      f.service.close();
    }
  });

  it("rechecks live state before renewing a near-expiry validation", async () => {
    const f = await fixture();
    try {
      expect((await f.validate()).active).toBe(true);
      f.readLiveState.mockResolvedValue({ ...f.state, userActive: false });
      f.advance(29_800);
      expect(await f.validate()).toMatchObject({ active: false, reasonCategory: "user_inactive" });
    } finally {
      f.service.close();
    }
  });

  it("does not renew an expired access token", async () => {
    const f = await fixture();
    try {
      expect((await f.validate()).active).toBe(true);
      f.advance(3_600_000);
      expect(await f.validate()).toMatchObject({ active: false, reasonCategory: "expired" });
    } finally {
      f.service.close();
    }
  });
});
