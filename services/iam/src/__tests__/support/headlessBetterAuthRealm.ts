import { createJwtPlugin } from "../../auth/realmJwt.js";
import { realmEndpoints } from "../../auth/providerSession.js";
import { createHash, randomBytes } from "node:crypto";
import { oauthProvider } from "@better-auth/oauth-provider";
import { betterAuth, type BetterAuthPlugin } from "better-auth";
import { memoryAdapter } from "better-auth/adapters/memory";
import type { ApplicationAuthRuntime } from "../../auth/AuthRealmFactory.js";
import {
  ApplicationAuthorizationContextService,
  type ActiveApplicationAuthorizationContext,
} from "../../api/http/application-auth/headless/ApplicationAuthorizationContextService.js";
import type { ApplicationAuthorizationContextRepository } from "../../repositories/ApplicationAuthorizationContextRepository.js";
import type { ApplicationOAuthClientRepository } from "../../repositories/ApplicationOAuthClientRepository.js";
import type { ApplicationAuthorizationContext } from "../../repositories/models/index.js";
import type { ApplicationAuthSecretService } from "../../services/ApplicationAuthSecretService.js";
import { OAuthClientSecretCodec } from "../../services/OAuthClientSecretCodec.js";

/**
 * Real Better Auth 1.7.30 realm (in-memory database) configured like an IAM
 * application realm: email/password, JWT and oauth-provider with a
 * confidential `skipConsent` service-managed web client.
 */
export const applicationId = "018f8f6d-7980-7000-9000-000000000010";
export const realm = {
  kind: "application",
  id: "018f8f6d-7980-7000-9000-000000000022",
  applicationId,
  organizationId: "018f8f6d-7980-7000-9000-000000000001",
} as const;
export const publicBaseUrl = "https://iam.example.test";
export const basePath = `/auth/applications/${applicationId}`;
export const issuer = `${publicBaseUrl}${basePath}`;
export const resource = `https://api.example.test/applications/${applicationId}`;
export const realmSecret = "test-realm-secret-0123456789abcdef0123456789abcdef";
export const clientId = "web-client";
export const clientSecret = "web-client-secret-0123456789";
export const redirectUri = "https://app.example.test/auth/callback";
export const scopes = ["openid", "profile", "email", "offline_access"];
export const email = "user@example.test";
export const password = "correct-horse-battery";

export const db: Record<string, Record<string, unknown>[]> = {
  user: [],
  session: [],
  account: [],
  verification: [],
  jwks: [],
  oauthClient: [],
  oauthRefreshToken: [],
  oauthAccessToken: [],
  oauthConsent: [],
  oauthResource: [],
  oauthClientResource: [],
};

const signing = createJwtPlugin(issuer, resource);
export const auth = betterAuth({
  baseURL: publicBaseUrl,
  basePath,
  secret: realmSecret,
  database: memoryAdapter(db),
  trustedOrigins: [publicBaseUrl],
  emailAndPassword: { enabled: true, autoSignIn: true },
  logger: { disabled: true },
  plugins: [
    signing,
    realmEndpoints(realm, signing),
    // Match the runtime's Better Auth 1.7.30 plugin init type adaptation.
    oauthProvider({
      // Better Auth requires redirect targets. IAM consumes the signed query in process
      // and exposes neither target as a public route.
      loginPage: `${basePath}/internal/authorization-query`,
      consentPage: `${basePath}/internal/unsupported-interaction`,
      postLogin: {
        page: `${basePath}/internal/unsupported-interaction`,
        shouldRedirect: () => false,
        consentReferenceId: () => realm.id,
      },
      scopes,
      resources: [resource],
      // Every client of the realm may request its single resource, as before oauth-provider 1.7.
      enforcePerClientResources: false,
      allowDynamicClientRegistration: false,
      allowPublicClientPrelogin: false,
      storeClientSecret: "hashed",
      storeTokens: "hashed",
      silenceWarnings: { oauthAuthServerConfig: true, openidConfig: true },
    }) as BetterAuthPlugin,
  ],
});

export const runtime = {
  auth,
  realm,
  basePath,
  resource,
  issuer,
  secretKeyVersion: 1,
} as unknown as ApplicationAuthRuntime;

export const contexts = new ApplicationAuthorizationContextService(
  {} as ApplicationAuthorizationContextRepository,
  {
    findActiveAuthorizationClient: async () => ({ redirectUris: [redirectUri], scopes }),
  } as unknown as ApplicationOAuthClientRepository,
  { deriveRealmSecret: () => realmSecret } as unknown as ApplicationAuthSecretService,
);

export function sha256(value: string, encoding: "base64url" = "base64url"): string {
  return createHash("sha256").update(value, "utf8").digest(encoding);
}

export function transaction(): { active: ActiveApplicationAuthorizationContext; verifier: string } {
  const verifier = randomBytes(32).toString("base64url");
  const now = new Date();
  const context = {
    id: sha256("transaction"),
    realmId: realm.id,
    clientId,
    redirectUriHash: sha256(redirectUri),
    postLoginReturnPathHash: sha256("/oauth2/continue"),
    state: randomBytes(16).toString("base64url"),
    nonce: randomBytes(16).toString("base64url"),
    codeChallenge: sha256(verifier),
    codeChallengeMethod: "S256",
    scopes,
    resource,
    secretKeyVersion: 1,
    channel: "headless",
    failedAttempts: 0,
    startedAt: now,
    createdAt: now,
    updatedAt: now,
    expiresAt: new Date(now.getTime() + 10 * 60 * 1_000),
    consumedAt: null,
  } as unknown as ApplicationAuthorizationContext;
  return { active: { opaqueId: "opaque", context }, verifier };
}

/** The direct provider fixture can host two clients. IAM has one per realm. */
export async function seedClient(clientId: string, clientSecret: string) {
  const context = await auth.$context;
  await context.adapter.create({
    model: "oauthClient",
    data: {
      clientId,
      clientSecret: new OAuthClientSecretCodec().hash(clientSecret),
      disabled: false,
      skipConsent: true,
      enableEndSession: true,
      scopes,
      redirectUris: [redirectUri],
      postLogoutRedirectUris: [],
      tokenEndpointAuthMethod: "client_secret_basic",
      grantTypes: ["authorization_code", "refresh_token"],
      responseTypes: ["code"],
      public: false,
      type: "web",
      requirePKCE: true,
      createdAt: new Date(),
      updatedAt: new Date(),
    },
  });
}

export async function seedHeadlessRealm(): Promise<void> {
  await seedClient(clientId, clientSecret);
  await auth.api.signUpEmail({ body: { email, password, name: "User" } });
}

/** Exchange a code on the token endpoint as the client application server does. */
export function exchangeCode(code: string, verifier: string): Promise<Response> {
  return directProtocol("token", {
    grant_type: "authorization_code",
    code,
    code_verifier: verifier,
    redirect_uri: redirectUri,
    resource,
  });
}

export function directProtocol(
  path: "token" | "introspect" | "revoke",
  body: Record<string, string>,
  id = clientId,
  secret = clientSecret,
) {
  return auth.handler(
    new Request(`${issuer}/oauth2/${path}`, {
      method: "POST",
      headers: {
        authorization: `Basic ${Buffer.from(`${id}:${secret}`).toString("base64")}`,
        "content-type": "application/x-www-form-urlencoded",
      },
      body: new URLSearchParams(body).toString(),
    }),
  );
}
