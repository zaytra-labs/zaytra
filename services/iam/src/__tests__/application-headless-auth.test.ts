import { authMethodPolicy } from "../auth/authMethods.js";
import { describe, expect, it } from "@jest/globals";
import type { FastifyRequest } from "fastify";
import {
  APPLICATION_AUTH_FORBIDDEN_ROUTES,
  createEffectiveApplicationAuthRouteManifest,
} from "../auth/applicationAuthRouteManifest.js";
import {
  ApplicationHeadlessError,
  mapSocialError,
  parseAuthorizationRedirect,
  readBetterAuthRedirect,
  readEndUser,
} from "../api/http/application-auth/headless/ApplicationAuthHeadlessController.js";
import {
  isHeadlessPath,
  parseHeadlessTransactionPath,
} from "../api/http/application-auth/routeManifest.js";
import type { ApplicationOAuthClientCredentials } from "../repositories/ApplicationOAuthClientRepository.js";
import {
  ApplicationOAuthClientAuthenticator,
  parseBasicClientCredentials,
} from "../services/ApplicationOAuthClientAuthenticator.js";
import { OAuthClientSecretCodec } from "../services/OAuthClientSecretCodec.js";
import {
  ApplicationAuthRateLimiter,
  InMemoryApplicationAuthRateLimitAdapter,
} from "../services/ApplicationAuthRateLimiter.js";

const applicationId = "018f8f6d-7980-7000-9000-000000000010";
const realm = { kind: "application" as const, id: "realm", applicationId, organizationId: "owner" };
const codec = new OAuthClientSecretCodec();
const transactionId = "A".repeat(43);

function basic(clientId: string, secret: string): string {
  return `Basic ${Buffer.from(`${clientId}:${secret}`, "utf8").toString("base64")}`;
}

function credentials(
  overrides: Partial<ApplicationOAuthClientCredentials> = {},
): ApplicationOAuthClientCredentials {
  return {
    realmId: realm.id,
    revision: 1,
    clientId: "web-client",
    public: false,
    tokenEndpointAuthMethod: "client_secret_basic",
    clientSecretHash: codec.hash("current-secret"),
    previousClientSecretHash: codec.hash("previous-secret"),
    previousSecretActive: true,
    skipConsent: true,
    ...overrides,
  } as ApplicationOAuthClientCredentials;
}

function authenticator(stored: ApplicationOAuthClientCredentials | null) {
  return new ApplicationOAuthClientAuthenticator({ findCredentials: async () => stored }, codec);
}

function request(headers: Record<string, string | string[]>): FastifyRequest {
  return { headers } as unknown as FastifyRequest;
}

describe("headless client authentication", () => {
  it("accepts the current secret", async () => {
    const result = await authenticator(credentials()).authenticateHeadless(
      realm,
      basic("web-client", "current-secret"),
    );
    expect(result?.secretMatch).toBe("current");
  });

  it("accepts the previous secret inside the rotation window", async () => {
    const result = await authenticator(credentials()).authenticateConfidential(
      realm,
      basic("web-client", "previous-secret"),
    );
    expect(result?.secretMatch).toBe("previous");
  });

  it("rejects the previous secret after the rotation window", async () => {
    const stored = credentials({
      previousSecretActive: false,
    });
    await expect(
      authenticator(stored).authenticateConfidential(realm, basic("web-client", "previous-secret")),
    ).resolves.toBeNull();
  });

  it.each([
    ["a wrong secret", credentials(), "wrong-secret"],
    ["a public client", credentials({ public: true }), "current-secret"],
    [
      "a client without client_secret_basic",
      credentials({
        tokenEndpointAuthMethod: "client_secret_post",
      } as Partial<ApplicationOAuthClientCredentials>),
      "current-secret",
    ],
    ["an unknown client", null, "current-secret"],
  ])("rejects %s", async (_label, stored, secret) => {
    await expect(
      authenticator(stored).authenticateConfidential(realm, basic("web-client", secret)),
    ).resolves.toBeNull();
  });

  it.each([["consent is not skipped", credentials({ skipConsent: false })]])(
    "rejects headless access when %s",
    async (_label, stored) => {
      await expect(
        authenticator(stored).authenticateHeadless(realm, basic("web-client", "current-secret")),
      ).resolves.toBeNull();
    },
  );

  it("honors the registered protocol method and rejects ambiguous credentials", async () => {
    const post = authenticator(credentials({ tokenEndpointAuthMethod: "client_secret_post" }));
    const form = new URLSearchParams({ client_id: "web-client", client_secret: "current-secret" });
    const header = basic("web-client", "current-secret");
    expect(await post.authenticateProtocol(realm, undefined, form)).toBeNull();
    expect(await post.authenticateProtocol(realm, header, new URLSearchParams())).toBeNull();
    expect(
      await post.authenticateProtocol({ kind: "platform", id: realm.id }, undefined, form, false),
    ).toBeNull();
    const confidential = authenticator(credentials());
    expect(await confidential.authenticateProtocol(realm, header, form)).toBeNull();
    expect(
      await confidential.authenticateProtocol(
        realm,
        header,
        new URLSearchParams({ client_id: "another" }),
      ),
    ).toBeNull();
    form.append("client_id", "web-client");
    expect(await post.authenticateProtocol(realm, undefined, form)).toBeNull();
    const client = authenticator(
      credentials({ public: true, tokenEndpointAuthMethod: "none", clientSecretHash: null }),
    );
    const publicForm = new URLSearchParams({ client_id: "web-client" });
    expect(await client.authenticateProtocol(realm, undefined, publicForm)).toBeNull();
    expect(
      (await confidential.authenticateProtocol(realm, header, publicForm))?.authentication
        ?.secretMatch,
    ).toBe("current");
  });

  it("parses Basic credentials with form decoding", () => {
    expect(parseBasicClientCredentials(basic("a%20b", "s:e"))).toEqual({
      clientId: "a b",
      clientSecret: "s:e",
    });
    expect(parseBasicClientCredentials(basic("web-client", "a+b%2B"))).toEqual({
      clientId: "web-client",
      clientSecret: "a b+",
    });
    expect(parseBasicClientCredentials("Bearer x")).toBeNull();
    expect(parseBasicClientCredentials(basic("", "secret"))).toBeNull();
    expect(parseBasicClientCredentials(basic("client", ""))).toBeNull();
    expect(parseBasicClientCredentials(undefined)).toBeNull();
  });
});

describe("headless routes", () => {
  it("parses transaction step paths", () => {
    expect(
      parseHeadlessTransactionPath(`/headless/v1/transactions/${transactionId}/password/sign-in`),
    ).toEqual({ transactionId, step: "password/sign-in" });
    expect(
      parseHeadlessTransactionPath(`/headless/v1/transactions/${transactionId}/social/start`),
    ).toEqual({ transactionId, step: "social/start" });
    expect(
      parseHeadlessTransactionPath("/headless/v1/transactions/short/password/sign-in"),
    ).toBeNull();
    expect(
      parseHeadlessTransactionPath(`/headless/v1/transactions/${transactionId}/password/reset`),
    ).toBeNull();
    expect(isHeadlessPath("/headless/v1/configuration")).toBe(true);
    expect(isHeadlessPath("/headlessx")).toBe(false);
  });

  it("closes direct Better Auth JSON sign-in routes", () => {
    const manifest = createEffectiveApplicationAuthRouteManifest(
      authMethodPolicy(
        "application",
        {
          registrationMode: "open",
          emailVerificationRequired: true,
          passwordSignInEnabled: true,
          passwordSignUpEnabled: true,
          passwordResetEnabled: true,
          emailOtpSignInEnabled: true,
          emailOtpSignUpEnabled: true,
          phoneOtpSignInEnabled: true,
          phoneOtpSignUpEnabled: true,
        },
        { verification: true, reset: true, emailOtp: true, sms: true },
        [{ provider: "google", enabled: true }],
      ),
    );
    const allowed = manifest.allowedRoutes.map((route) => `${route.method} ${route.path}`);
    for (const path of [
      "/sign-in/email",
      "/sign-up/email",
      "/sign-in/email-otp",
      "/email-otp/send-verification-otp",
      "/phone-number/send-otp",
      "/phone-number/verify",
      "/sign-in/social",
      "/request-password-reset",
    ]) {
      expect(allowed).not.toContain(`POST ${path}`);
      expect(
        APPLICATION_AUTH_FORBIDDEN_ROUTES.some(
          (route) => route.method === "POST" && route.path === path,
        ),
      ).toBe(true);
    }
    for (const route of allowed) {
      expect(route).toMatch(
        /^(GET|POST) \/(headless\/v1\/.*|oauth2\/(token|revoke|introspect|userinfo)|jwks|callback\/google)$/u,
      );
    }
    expect(allowed).toContain("POST /headless/v1/transactions");
    expect(allowed).toContain("POST /headless/v1/transactions/{transaction}/password/sign-in");
    expect(allowed).toContain("GET /headless/v1/social/launch");
  });
});

describe("headless authorization response", () => {
  const expected = { state: "s".repeat(32), issuer: "https://iam.example.com/auth/applications/x" };

  it("accepts a single code with matching state and issuer", () => {
    const target = new URL("https://app.example.com/callback");
    target.searchParams.set("code", "code-1");
    target.searchParams.set("state", expected.state);
    target.searchParams.set("iss", expected.issuer);
    expect(parseAuthorizationRedirect(target.toString(), expected)).toEqual({
      code: "code-1",
      state: expected.state,
      iss: expected.issuer,
    });
  });

  it.each([
    ["a second code", "code=a&code=b"],
    ["a foreign state", "code=a&state=other"],
    ["an error", "code=a&error=access_denied"],
  ])("rejects a redirect with %s", (_label, query) => {
    const target = new URL(`https://app.example.com/callback?${query}`);
    if (!target.searchParams.has("state")) {
      target.searchParams.set("state", expected.state);
    }
    target.searchParams.set("iss", expected.issuer);
    expect(parseAuthorizationRedirect(target.toString(), expected)).toBeNull();
  });

  it("reads Better Auth JSON and Location redirects", async () => {
    await expect(
      readBetterAuthRedirect(Response.json({ redirect: true, url: "https://a.example/cb" })),
    ).resolves.toBe("https://a.example/cb");
    await expect(
      readBetterAuthRedirect(
        new Response(null, { status: 302, headers: { location: "https://b.example/cb" } }),
      ),
    ).resolves.toBe("https://b.example/cb");
    await expect(readBetterAuthRedirect(Response.json({ token: "x" }))).resolves.toBeNull();
    await expect(
      readBetterAuthRedirect(Response.json({ code: "INVALID" }, { status: 401 })),
    ).resolves.toBeNull();
  });

  it("maps social provider errors to the public set", () => {
    expect(mapSocialError("access_denied")).toBe("access_denied");
    expect(mapSocialError("account_not_linked")).toBe("account_not_linked");
    expect(mapSocialError("unable_to_get_user_info")).toBe("server_error");
    expect(mapSocialError(null)).toBe("server_error");
  });
});

describe("headless end-user headers", () => {
  it("requires a valid end-user IP", () => {
    expect(readEndUser(request({ "zaytra-end-user-ip": "203.0.113.7" }))).toEqual({
      ip: "203.0.113.7",
      userAgent: null,
    });
    const invalid: Record<string, string>[] = [{}, { "zaytra-end-user-ip": "not-an-ip" }];
    for (const headers of invalid) {
      expect(() => readEndUser(request(headers))).toThrow(ApplicationHeadlessError);
    }
  });

  it("rejects an oversized or duplicated end-user agent", () => {
    expect(() =>
      readEndUser(
        request({
          "zaytra-end-user-ip": "2001:db8::1",
          "zaytra-end-user-agent": "a".repeat(513),
        }),
      ),
    ).toThrow(ApplicationHeadlessError);
    expect(() =>
      readEndUser(request({ "zaytra-end-user-ip": ["203.0.113.7", "203.0.113.8"] })),
    ).toThrow(ApplicationHeadlessError);
  });
});

describe("headless identity rate limits", () => {
  const identity = {
    realmId: applicationId,
    normalizedEmail: "user@example.test",
    secret: "secret",
  };

  it("counts only failed password sign-ins per identity", async () => {
    const limiter = new ApplicationAuthRateLimiter(new InMemoryApplicationAuthRateLimitAdapter());

    for (let attempt = 0; attempt < 50; attempt += 1) {
      await limiter.assertPasswordSignInIdentityAvailable(identity);
    }
    for (let failure = 0; failure < 20; failure += 1) {
      await limiter.recordPasswordSignInIdentityFailure(identity);
    }

    await expect(limiter.assertPasswordSignInIdentityAvailable(identity)).rejects.toMatchObject({
      statusCode: 429,
      oauthError: "slow_down",
    });
  });

  it("fails closed when the port cannot check a failure-only bucket", async () => {
    const limiter = new ApplicationAuthRateLimiter({ consume: async () => ({ allowed: true }) });

    await expect(limiter.assertPasswordSignInIdentityAvailable(identity)).rejects.toMatchObject({
      statusCode: 503,
    });
  });

  it("limits one-time code requests per identity regardless of IP", async () => {
    const limiter = new ApplicationAuthRateLimiter(new InMemoryApplicationAuthRateLimitAdapter());
    const input = {
      realmId: applicationId,
      channel: "phone" as const,
      identity: "+380501112233",
      secret: "s",
    };

    for (let request = 0; request < 10; request += 1) {
      await limiter.assertOtpRequestIdentity(input);
    }

    await expect(limiter.assertOtpRequestIdentity(input)).rejects.toMatchObject({
      statusCode: 429,
    });
  });
});
