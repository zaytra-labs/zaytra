import { describe, expect, it } from "@jest/globals";
import type { OAuthClaimExtensionInput } from "@better-auth/oauth-provider";
import type { Database } from "../infrastructure/db/database.js";
import { createRealmOAuthClaimsPolicy } from "../auth/applicationOAuthClaims.js";
import {
  assertTokenEndpoint,
  exchangeRequest,
  tokenAdapter,
  runProvider,
} from "../auth/exchangeContext.js";
import { OAuthInvariantError } from "../auth/OAuthInvariantError.js";
import { refreshDisposition } from "../auth/tokenResponse.js";
import { auth } from "./support/headlessBetterAuthRealm.js";
import { ADMIN_CLIENT_ID, ADMIN_RESOURCE } from "../auth/platformBootstrap.js";
import { tokenKey } from "../auth/tokenKey.js";

const realm = { kind: "platform", id: "realm" } as const;
const claims = createRealmOAuthClaimsPolicy(realm, ADMIN_RESOURCE);
const access = claims.extensions![0].claims!.accessToken!;
const source = {
  realmId: realm.id,
  grantId: "grant",
  clientId: ADMIN_CLIENT_ID,
  userId: "user",
  sessionId: "sid",
  audience: ADMIN_RESOURCE,
  codeId: "code-key",
  predecessorId: "R1",
  scopes: ["openid", "email", "offline_access"],
  deadline: new Date(Date.now() + 30_000).toISOString(),
  deadlineSeconds: Math.floor(Date.now() / 1000) + 30,
};
const request = {
  realm,
  clientId: ADMIN_CLIENT_ID,
  audience: ADMIN_RESOURCE,
  grantType: "refresh_token",
  key: tokenKey("token", "refresh_token"),
  revision: 1,
  clientRevision: 1,
  previousSecret: false,
} as const;
const input = {
  ctx: { path: "/oauth2/token" },
  grantType: request.grantType,
  referenceId: realm.id,
  client: { clientId: ADMIN_CLIENT_ID },
  user: { id: source.userId, realmId: realm.id },
  sessionId: source.sessionId,
  scopes: ["openid", "email"],
  resources: [ADMIN_RESOURCE],
} as unknown as OAuthClaimExtensionInput;
const tx = {} as Database;
const endpoint = async () =>
  assertTokenEndpoint(
    tx,
    realm.id,
    { grant_type: "refresh_token", refresh_token: "token" },
    (await auth.$context).options,
  );

describe("OAuth claim extension boundaries", () => {
  it("does not mistake missing issuance state for introspection", async () => {
    await expect(access(input)).rejects.toThrow("Invalid OAuth issuance context");
    await expect(access({ ...input, grantType: undefined })).rejects.toThrow();
    const read = { ...input, ctx: { path: "/oauth2/introspect" }, grantType: undefined };
    expect(await access(read as OAuthClaimExtensionInput)).toEqual({});
    expect(exchangeRequest(realm.id)).toBeUndefined();
    const profile = await claims.customIdTokenClaims!({
      user: input.user!,
      scopes: input.scopes,
      metadata: {},
    });
    expect(profile).toEqual({ actor_type: "platform_user" });
  });

  it.each(["claims first", "refresh first"])("binds independent outputs with %s", async (order) => {
    const stage = tokenAdapter((await auth.$context).adapter, realm.id);
    const row = {
      clientId: source.clientId,
      userId: source.userId,
      sessionId: source.sessionId,
      scopes: input.scopes,
      resources: input.resources,
      authorizationCodeId: source.codeId,
      referenceId: realm.id,
      token: tokenKey("next", "refresh_token"),
      createdAt: new Date(),
      expiresAt: new Date(Date.now() + 30_000),
    };
    let release!: () => void;
    const closed = new Promise<void>((resolve) => {
      release = resolve;
    });
    let late!: Promise<void>;
    const result = await runProvider(tx, request, source, async () => {
      await endpoint();
      late = closed.then(() => {
        expect(() => stage.findMany({ model: "jwks" })).toThrow("OAuth transaction is unavailable");
        expect(() => stage.findMany({ model: "oauthRefreshToken" })).toThrow(
          "OAuth transaction is unavailable",
        );
      });
      const create = () => stage.create({ model: "oauthRefreshToken", data: row });
      if (order === "refresh first") {
        await create();
      }
      const expected = { actor_type: "platform_user", token_family_id: source.grantId };
      expect(await access(input)).toEqual(expected);
      expect(await access(input)).toEqual(expected);
      if (order === "claims first") {
        await create();
      }
      return Response.json({});
    });
    release();
    await late;
    const grant = result.confirmed!;
    const [next] = result.candidates;
    expect(grant.scopes).toEqual(input.scopes);
    expect(refreshDisposition(grant, source, "next", [next])).toBe(next);
    expect(refreshDisposition(grant, source, undefined, [])).toBeNull();
    expect(() => refreshDisposition(grant, source, undefined, [next])).toThrow(OAuthInvariantError);
    expect(() => refreshDisposition(grant, source, "next", [])).toThrow();
    expect(() => refreshDisposition(grant, grant, "next", [next])).toThrow();
    expect(() => refreshDisposition(source, source, undefined, [])).toThrow();
    for (const change of [
      { sessionId: "other" },
      { scopes: source.scopes },
      { authorizationCodeId: "other" },
    ]) {
      expect(() => refreshDisposition(grant, source, "next", [{ ...next, ...change }])).toThrow();
    }
    expect(exchangeRequest(realm.id)).toBeUndefined();
  });

  it("isolates concurrent requests through one realm adapter", async () => {
    const stage = tokenAdapter((await auth.$context).adapter, realm.id);
    let release!: () => void;
    const ready = new Promise<void>((resolve) => {
      release = resolve;
    });
    let count = 0;
    const issue = (value: string) =>
      runProvider(tx, request, source, async () => {
        await endpoint();
        await stage.create({
          model: "oauthRefreshToken",
          data: {
            token: value,
            clientId: source.clientId,
            userId: source.userId,
            scopes: input.scopes,
            expiresAt: new Date(Date.now() + 30_000),
            createdAt: new Date(),
          },
        });
        if (++count === 2) {
          release();
        }
        await ready;
        await access(input);
        return Response.json({});
      });
    const results = await Promise.all([issue("first"), issue("second")]);
    expect(results.map((result) => result.candidates.map((row) => row.token))).toEqual([
      ["first"],
      ["second"],
    ]);
  });

  it("fails the entire operation on a second, contradictory confirmation", async () => {
    await expect(
      runProvider(tx, request, source, async () => {
        await endpoint();
        await access(input);
        await expect(access({ ...input, scopes: ["openid"] })).rejects.toThrow();
        return Response.json({});
      }),
    ).rejects.toThrow("Conflicting OAuth claims");
  });
});
