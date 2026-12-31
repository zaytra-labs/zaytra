import { epochMicroseconds, fromEpochMilliseconds } from "@zaytra/drizzle-query";
import { describe, expect, it, jest } from "@jest/globals";
import { exportJWK, generateKeyPair, SignJWT } from "jose";
import { ApplicationTokenValidationService } from "../services/ApplicationTokenValidationService.js";
import type {
  ApplicationTokenLiveStateRecord,
  ApplicationTokenValidationRepository,
} from "../repositories/ApplicationTokenValidationRepository.js";
import { ADMIN_CLIENT_ID, ADMIN_RESOURCE } from "../auth/platformBootstrap.js";
import {
  ApplicationAuthLiveStateInvalidationBus,
  createApplicationAuthLiveStateInvalidationEvent,
} from "../events/application-auth/index.js";
import { tokenKey } from "../auth/tokenKey.js";

async function fixture() {
  let now = Date.parse("2026-01-01T00:00:00.800Z");
  const applicationId = "018f8f6d-7980-7000-9000-000000000001";
  const audience = `urn:zaytra:application:${applicationId}`;
  const origin = "https://iam.example.test";
  const { publicKey, privateKey } = await generateKeyPair("EdDSA");
  const state: ApplicationTokenLiveStateRecord = {
    clientActive: true,
    userActive: true,
    tokenFamilyActive: true,
    sessionExpiresAt: fromEpochMilliseconds(now + 3_600_000),
    grantExpiresAt: fromEpochMilliseconds(now + 600_000),
    scopes: ["openid", "profile"],
    consentId: null,
  };
  const readLiveState = jest.fn(async () => ({ ...state }));
  const findSigningKey = jest.fn(async () => ({
    id: "key",
    publicKey: JSON.stringify(await exportJWK(publicKey)),
  }));
  const findRefreshTokenByHash = jest
    .fn<ApplicationTokenValidationRepository["findRefreshTokenByHash"]>()
    .mockResolvedValue(null);
  const revokeTokenFamily = jest.fn(async () => 1);
  const clock = jest.fn(() => new Date(now));
  const service = new ApplicationTokenValidationService(
    {
      readLiveState,
      findSigningKey,
      findRefreshTokenByHash,
      revokeTokenFamily,
    } as unknown as ApplicationTokenValidationRepository,
    new ApplicationAuthLiveStateInvalidationBus(),
    origin,
    "platform",
    clock,
  );
  const claims = {
    application_id: applicationId,
    actor_type: "application_user",
    client_id: "client",
    azp: "client",
    sid: "session",
    sub: "user",
    token_family_id: "01949cd0-0792-7b00-b992-71ae4a424786",
    scope: "openid",
    iss: origin + "/auth/applications/" + applicationId,
    aud: audience,
    iat: Math.floor(now / 1000),
    exp: Math.floor(now / 1000) + 3600,
  };
  const sign = (override: Record<string, unknown> = {}, typ = "at+jwt") =>
    new SignJWT({ ...claims, ...override })
      .setProtectedHeader({ alg: "EdDSA", kid: "key", typ })
      .sign(privateKey);
  const token = await sign();
  const platform = await sign({
    actor_type: "platform_user",
    application_id: undefined,
    iss: origin + "/auth/platform",
    aud: ADMIN_RESOURCE,
    client_id: ADMIN_CLIENT_ID,
    azp: ADMIN_CLIENT_ID,
  });
  const input = {
    token,
    realm: { kind: "application", applicationId, id: "realm", organizationId: "owner" },
    expectedAudience: audience,
  } as const;
  return {
    service,
    clock,
    input,
    claims,
    platform,
    sign,
    state,
    readLiveState,
    findSigningKey,
    findRefreshTokenByHash,
    revokeTokenFamily,
    validate: (value = token) => service.validateAccessToken({ ...input, token: value }),
    advance: (ms: number) => {
      now += ms;
    },
  };
}

describe("Live OAuth validation", () => {
  it("SC-lv41 SC-m0a2 checks the original Admin session without replaying the bearer", async () => {
    const f = await fixture();
    const verified = await f.service.validateAdminAccessToken(f.platform);
    if (verified.status !== "active") {
      throw new Error("Missing test grant");
    }
    const authorization = {
      kind: "account",
      mode: "TENANT",
      subject: verified.userId,
      sessionId: verified.sessionId,
      admittedAt: f.clock().getTime(),
      grant: {
        id: verified.tokenFamilyId,
        scopes: verified.scopes,
        expiresAt: Number(epochMicroseconds(verified.expiresAt) / 1000n),
        expirySource: verified.expirySource,
      },
    } as const;
    expect(await f.service.verifyWorkflowGrant(authorization)).toBe(true);
    expect(f.readLiveState).toHaveBeenLastCalledWith({
      realm: { kind: "platform", id: "platform" },
      audience: ADMIN_RESOURCE,
      clientId: ADMIN_CLIENT_ID,
      userId: verified.userId,
      sessionId: verified.sessionId,
      tokenFamilyId: verified.tokenFamilyId,
      now: fromEpochMilliseconds(f.clock().getTime()),
    });
    expect(
      await f.service.verifyWorkflowGrant({
        ...authorization,
        grant: { ...authorization.grant, scopes: ["other"] },
      }),
    ).toBe(false);
    f.readLiveState.mockRejectedValueOnce(new Error("storage unavailable"));
    await expect(f.service.verifyWorkflowGrant(authorization)).rejects.toThrow(
      "storage unavailable",
    );
    f.state.tokenFamilyActive = false;
    expect(await f.service.verifyWorkflowGrant(authorization)).toBe(false);
    f.state.tokenFamilyActive = true;
    f.advance(600001);
    expect(await f.service.verifyWorkflowGrant(authorization)).toBe(false);
  });

  it("SC-lv41 selects the realm before reading claims, even when both share a test key", async () => {
    const f = await fixture();
    expect(await f.service.validateAdminAccessToken(f.platform)).toMatchObject({
      status: "active",
      realm: { id: "platform" },
      userId: "user",
      sessionId: "session",
      expiresAt: f.state.grantExpiresAt,
      expirySource: "grant",
      consentId: null,
    });
    expect(await f.service.validateAdminAccessToken(f.input.token)).toMatchObject({
      status: "invalid",
    });
    expect(f.findSigningKey).toHaveBeenLastCalledWith({ id: "platform", kind: "platform" }, "key");
    expect(await f.validate(f.platform)).toMatchObject({ status: "invalid" });
    expect(await f.validate()).toMatchObject({ status: "active", realm: f.input.realm });
    expect(f.readLiveState).toHaveBeenCalledTimes(2);
  });

  it("SC-lv41 refuses non-access credentials and unverified expiry before reading grants", async () => {
    const f = await fixture();
    for (const token of [
      "internal",
      "authorization-code",
      "opaque-refresh",
      "a.b.c",
      await f.sign({}, "JWT"),
    ]) {
      expect(await f.service.validateAdminAccessToken(token)).toMatchObject({ status: "invalid" });
    }
    expect(f.findSigningKey).not.toHaveBeenCalled();
    const forged = f.input.token.split(".");
    forged[2] = "a".repeat(86);
    f.advance(3_600_000);
    expect(await f.validate(forged.join("."))).toEqual({
      status: "invalid",
      reasonCategory: "signature_invalid",
    });
    expect(await f.validate()).toEqual({ status: "invalid", reasonCategory: "expired" });
    expect(f.readLiveState).not.toHaveBeenCalled();
  });

  it("SC-lv41 enforces exact identity, audience, issuer, type, time, grant and scope", async () => {
    const f = await fixture();
    for (const change of [
      { iss: f.claims.iss + "/" },
      { aud: [f.claims.aud, ADMIN_RESOURCE] },
      { actor_type: "platform_user" },
      { application_id: undefined },
      { sub: "" },
      { sid: null },
      { client_id: "other" },
      { azp: undefined },
      { token_family_id: "invalid" },
      { nbf: f.claims.iat + 90 },
      { exp: f.claims.iat },
      { iat: f.claims.iat + 60 },
      { scope: "openid openid" },
      { scope: "unknown" },
      { scope: "" },
    ]) {
      expect(await f.validate(await f.sign(change))).toMatchObject({ status: "invalid" });
    }
    expect(f.readLiveState).not.toHaveBeenCalled();
    expect(await f.validate(await f.sign({ scope: "openid email" }))).toEqual({
      status: "invalid",
      reasonCategory: "token_family_revoked",
    });
  });

  it.each([
    ["session", "session_inactive"],
    ["grant", "token_family_revoked"],
    ["token", "expired"],
  ] as const)(
    "SC-lv51 attributes a %s deadline crossed during a live read",
    async (source, reasonCategory) => {
      const f = await fixture();
      const deadline = f.claims.exp * 1_000;
      f.state.sessionExpiresAt = fromEpochMilliseconds(
        source === "session" ? deadline - 1_000 : deadline + 60_000,
      );
      f.state.grantExpiresAt = fromEpochMilliseconds(
        source === "grant" ? deadline - 1_000 : deadline + 60_000,
      );
      expect(await f.validate()).toMatchObject({ status: "active", expirySource: source });
      f.readLiveState.mockImplementationOnce(async () => {
        f.clock.mockReturnValue(new Date(source === "token" ? deadline : deadline - 1_000));
        return { ...f.state };
      });
      expect(await f.validate()).toEqual({ status: "invalid", reasonCategory });
    },
  );

  it("SC-lv51 uses one timestamp for every decision after the live read", async () => {
    const f = await fixture();
    const expiresAt = f.state.grantExpiresAt!;
    f.readLiveState.mockImplementationOnce(async () => {
      f.clock.mockClear();
      f.clock
        .mockReturnValueOnce(new Date(Number(epochMicroseconds(expiresAt) / 1000n) - 1))
        .mockReturnValue(new Date(expiresAt));
      return { ...f.state };
    });
    expect(await f.validate()).toMatchObject({
      status: "active",
      expirySource: "grant",
      expiresAt,
    });
    expect(f.clock).toHaveBeenCalledTimes(1);
    expect(await f.validate()).toEqual({
      status: "invalid",
      reasonCategory: "token_family_revoked",
    });
  });

  it("SC-lv42 propagates dependent failures without caching either decision", async () => {
    const f = await fixture();
    expect((await f.validate()).status).toBe("active");
    f.findSigningKey.mockRejectedValueOnce(new Error("key store offline"));
    expect(await f.validate()).toEqual({ status: "unavailable" });
    f.readLiveState.mockRejectedValueOnce(new Error("database offline"));
    expect(await f.validate()).toEqual({ status: "unavailable" });
    expect((await f.validate()).status).toBe("active");
    f.state.userActive = false;
    expect(await f.validate()).toEqual({ status: "invalid", reasonCategory: "user_inactive" });
    f.state.userActive = true;
    f.state.sessionExpiresAt = fromEpochMilliseconds(0);
    expect(await f.validate()).toEqual({ status: "invalid", reasonCategory: "session_inactive" });
  });

  it("SC-lv43 never shares an earlier read with a request starting after commit", async () => {
    const f = await fixture();
    const old = { ...f.state };
    let entered!: () => void;
    let finish!: () => void;
    const pending = new Promise<void>((resolve) => {
      entered = resolve;
    });
    const resume = new Promise<void>((resolve) => {
      finish = resolve;
    });
    f.readLiveState.mockImplementationOnce(async () => {
      entered();
      await resume;
      return old;
    });
    const before = f.validate();
    await pending;
    f.state.tokenFamilyActive = false;
    try {
      expect(await f.validate()).toEqual({
        status: "invalid",
        reasonCategory: "token_family_revoked",
      });
    } finally {
      finish();
    }
    expect((await before).status).toBe("active");
    expect((await f.validate()).status).toBe("invalid");
    expect(f.readLiveState).toHaveBeenCalledTimes(3);
  });

  it("reports notification failures after commit and continues delivery to other subscribers", async () => {
    const report = jest.fn();
    const publish = jest.fn(async () => {
      throw new Error("transport offline");
    });
    const bus = new ApplicationAuthLiveStateInvalidationBus(
      {
        publish,
        subscribe: async () => () => {},
      },
      report,
    );
    const received = jest.fn(() => {});
    bus.subscribe(() => {
      throw new Error("handler failed");
    });
    bus.subscribe(received);
    const event = createApplicationAuthLiveStateInvalidationEvent({
      kind: "session",
      applicationId: "app",
      sessionId: "session",
    });
    await bus.publishAfterCommit(event);
    expect(received).toHaveBeenCalledWith(event);
    expect(publish).toHaveBeenCalledWith(event);
    expect(report).toHaveBeenCalledWith(expect.any(Error), "local");
    expect(report).toHaveBeenCalledWith(expect.any(Error), "transport");
    await expect(bus.publishRequired(event)).rejects.toThrow("handler failed");
  });

  it("SC-lv44 never uses an access JWT to revoke a grant", async () => {
    const f = await fixture();
    const input = { ...f.input, expectedClientId: "client" };
    expect(await f.service.revoke(input)).toBe("unsupported_token_type");
    expect(f.findRefreshTokenByHash).toHaveBeenCalledWith(
      input.realm,
      tokenKey(input.token, "refresh_token"),
    );
    expect(await f.service.revoke({ ...input, expectedClientId: "another" })).toBe("ok");
    f.advance(3_600_000);
    expect(await f.service.revoke(input)).toBe("ok");
    expect(f.revokeTokenFamily).not.toHaveBeenCalled();
  });

  it("SC-lv44 reports an unavailable refresh lookup without falling back to JWT validation", async () => {
    const f = await fixture();
    f.findRefreshTokenByHash.mockRejectedValueOnce(new Error("database offline"));
    expect(await f.service.revoke({ ...f.input, expectedClientId: "client" })).toBe("unavailable");
    expect(f.findSigningKey).not.toHaveBeenCalled();
    expect(f.revokeTokenFamily).not.toHaveBeenCalled();
  });
});
