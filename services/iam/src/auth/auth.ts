import { identifyAuthActor, markProviderEntry } from "../services/ApplicationAuthAuditService.js";
import { verifyProviderPassword } from "../repositories/AuthAccountRepository.js";
import { beginCredentialOperation } from "./credentialOperation.js";
import type { PlatformEmailVerification } from "../services/PlatformEmailVerification.js";
import { consentReference, exchangeTokens } from "./grantExchange.js";
import { betterAuth, type BetterAuthOptions, type BetterAuthPlugin } from "better-auth";
import { emailOTP, phoneNumber, twoFactor } from "better-auth/plugins";
import { createJwtPlugin } from "./realmJwt.js";
import { clientSecretStorage } from "./oauthStorage.js";
import { tokenKey } from "./tokenKey.js";
import { realmEndpoints } from "./providerSession.js";
import { assertTokenEndpoint, tokenAdapter } from "./exchangeContext.js";
import type { AuthenticatedApplicationOAuthClient } from "../services/ApplicationOAuthClientAuthenticator.js";
import { oauthProvider } from "@better-auth/oauth-provider";
import { createHmac } from "node:crypto";
import { iamTransactions, type Database } from "../infrastructure/db/database.js";
import type { ApplicationAuthDeliveryProfile } from "../repositories/models/application-auth.js";
import type { ApplicationAuthKeyring } from "../services/ApplicationAuthKeyring.js";
import type { AuthDeliveryPort } from "../services/AuthDeliveryPort.js";
import { authProofs } from "./authProofs.js";
import type { ApplicationAuthSecretService } from "../services/ApplicationAuthSecretService.js";
import type { ApplicationUserLifecyclePort } from "../services/ApplicationUserLifecyclePort.js";
import type { ApplicationAuthLiveStateInvalidationBus } from "../events/application-auth/index.js";
import { realmCookiePrefix, type AuthRealm } from "./AuthScope.js";
import {
  OTP,
  credentialPassword,
  phoneNumber as phoneField,
  signInProviders,
  type AuthMethodPolicy,
} from "./authMethods.js";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { BASE_ERROR_CODES } from "@better-auth/core/error";
import {
  APPLICATION_EMAIL_VERIFICATION_TOKEN_TTL_SECONDS,
  APPLICATION_PASSWORD_RESET_TOKEN_TTL_SECONDS,
  APPLICATION_SESSION_FRESH_AGE_SECONDS,
} from "./applicationAuthSessionPolicy.js";
import { type ApplicationAuthUiLocale } from "./applicationAuthConfiguration.js";
import {
  assertApplicationSocialProviderScopes,
  createApplicationSocialProviderOptions,
  getApplicationSocialProviderDefinition,
  type ApplicationAuthProviderName,
} from "./applicationSocialProviders.js";
import { createRealmOAuthClaimsPolicy } from "./applicationOAuthClaims.js";
import {
  APPLICATION_OAUTH_GRANT_TYPES,
  oauthScopes,
  APPLICATION_OAUTH_TOKEN_ENDPOINT_AUTH_METHODS,
} from "./applicationOAuthPolicy.js";
import { createScopedDrizzleAdapter } from "./scopedDrizzleAdapter.js";

interface IamAuthOptions extends BetterAuthOptions {
  plugins: [
    ReturnType<typeof createJwtPlugin>,
    ReturnType<typeof realmEndpoints>,
    ...BetterAuthPlugin[],
  ];
}

export interface ApplicationAuthProviderRuntimeConfiguration {
  provider: ApplicationAuthProviderName;
  clientId: string;
  clientSecret: string;
  scopes: readonly string[];
  disableSignUp: boolean;
}

export interface AuthRuntimeConfiguration {
  realm: AuthRealm;
  basePath: string;
  issuer: string;
  revision: number;
  secretKeyVersion: number;
  publicBaseUrl: string;
  resource: string;
  trustedOrigins: string[];
  policy: AuthMethodPolicy;
  defaultLocale: ApplicationAuthUiLocale;
  accessTokenTtlSeconds: number;
  idTokenTtlSeconds: number;
  refreshTokenTtlSeconds: number;
  sessionTtlSeconds: number;
  providers: readonly ApplicationAuthProviderRuntimeConfiguration[];
  deliveryProfile: ApplicationAuthDeliveryProfile | null;
}

export interface AuthProviderDependencies {
  db: Database;
  keyring: ApplicationAuthKeyring;
  secrets: ApplicationAuthSecretService;
  platformVerification: PlatformEmailVerification;
  delivery: AuthDeliveryPort;
  liveStateInvalidation?: ApplicationAuthLiveStateInvalidationBus;
  applicationUserLifecycle?: ApplicationUserLifecyclePort;
}

/** Compose both kinds of provider from a single resolved, revision-consistent policy. */
export function createRealmProvider(
  config: AuthRuntimeConfiguration,
  security: AuthProviderDependencies,
) {
  const { db } = security;
  const { realm, basePath, issuer, policy } = config;
  const { password, emailOtp, phoneOtp } = policy.methods;
  // Better Auth encrypts with the current version. Other installed versions are decrypt-only.
  const secrets = [
    config.secretKeyVersion,
    ...security.keyring.versions().filter((v) => v !== config.secretKeyVersion),
  ].map((version) => ({ version, value: security.secrets.deriveRealmSecret(realm, version) }));
  const delivery = authProofs(config, security);
  const socialProviders = createSocialProviders(config);
  const trustedProviders = config.providers
    .filter(
      ({ provider }) => getApplicationSocialProviderDefinition(provider).trustedForExplicitLinking,
    )
    .map(({ provider }) => provider);
  const accountLinking = {
    enabled: true,
    disableImplicitLinking: true,
    trustedProviders,
    allowDifferentEmails: false,
    allowUnlinkingAll: false,
    updateUserInfoOnLink: false,
  } as const;
  assertApplicationAccountLinkingPolicy(accountLinking);
  const claims = createRealmOAuthClaimsPolicy(realm, config.resource);
  const signing = createJwtPlugin(issuer, config.resource);
  const plugins: IamAuthOptions["plugins"] = [signing, realmEndpoints(realm, signing)];
  // Run before OAuth so the provisional password session never issues a grant.
  if (realm.kind === "platform") {
    plugins.push(twoFactor({ issuer: "Zaytra" }));
  }
  if (emailOtp.signIn) {
    plugins.push(
      emailOTP({
        ...OTP,
        resendStrategy: "rotate",
        storeOTP: "hashed",
        disableSignUp: !emailOtp.signUp,
        overrideDefaultEmailVerification: false,
        changeEmail: { enabled: false, verifyCurrentEmail: false },
        sendVerificationOTP: delivery.sendVerificationOTP,
      }),
    );
  }
  if (phoneOtp.signIn) {
    if (realm.kind !== "application") {
      throw new Error("Application phone OTP delivery is not configured");
    }
    plugins.push(
      phoneNumber({
        ...OTP,
        phoneNumberValidator: (value) => phoneField.safeParse(value).success,
        sendOTP: delivery.sendOTP,
        ...(phoneOtp.signUp
          ? {
              signUpOnVerification: {
                getTempEmail: (value: string) =>
                  createSyntheticPhoneEmail(realm.id, phoneField.parse(value), secrets[0].value),
                getTempName: () => "User",
              },
            }
          : {}),
      }),
    );
  }
  plugins.push(
    // Never cache snapshots of the client's rotating credentials.
    // In better-auth 1.7.30 the `init()` return type of the plugin does not match `BetterAuthPlugin`;
    // the options are still checked by `oauthProvider`.
    oauthProvider({
      // Better Auth requires redirect targets. IAM consumes the signed query in process
      // and exposes neither target as a public route.
      loginPage: `${basePath}/internal/authorization-query`,
      consentPage: `${basePath}/internal/unsupported-interaction`,
      postLogin: {
        page: `${basePath}/internal/unsupported-interaction`,
        shouldRedirect: () => false,
        consentReferenceId: ({ user, session }) => consentReference(db, realm, user.id, session.id),
      },
      scopes: [...oauthScopes(realm.kind)],
      advertisedMetadata: {
        token_endpoint_auth_methods_supported:
          realm.kind === "platform"
            ? ["client_secret_basic"]
            : [...APPLICATION_OAUTH_TOKEN_ENDPOINT_AUTH_METHODS],
      },
      resources: [config.resource],
      enforcePerClientResources: true,
      grantTypes: [...APPLICATION_OAUTH_GRANT_TYPES],
      accessTokenExpiresIn: config.accessTokenTtlSeconds,
      idTokenExpiresIn: config.idTokenTtlSeconds,
      refreshTokenExpiresIn: config.refreshTokenTtlSeconds,
      codeExpiresIn: 5 * 60,
      allowDynamicClientRegistration: false,
      allowUnauthenticatedClientRegistration: false,
      allowPublicClientPrelogin: false,
      disableJwtPlugin: false,
      storeClientSecret: clientSecretStorage(db, realm),
      storeTokens: { hash: tokenKey },
      clientPrivileges: () => false,
      ...claims,
    }) as BetterAuthPlugin,
  );

  const database = createScopedDrizzleAdapter(db, realm, {
    secretKeyVersion: config.secretKeyVersion,
    configurationRevision: config.revision,
    requireMfa: policy.requireMfa,
    keyring: security.keyring,
    liveStateInvalidation: security.liveStateInvalidation,
    applicationUserLifecycle: security.applicationUserLifecycle,
    signInProviders: signInProviders(policy),
    emailVerificationRequired: policy.emailVerificationRequired,
  });
  const instance = betterAuth<IamAuthOptions>({
    ...createCommonOptions(realm),
    database: (options: BetterAuthOptions) => tokenAdapter(database(options), realm.id),
    secrets,
    secret: secrets[0].value,
    baseURL: config.publicBaseUrl,
    basePath,
    trustedOrigins: config.trustedOrigins,
    advanced: {
      cookiePrefix: realmCookiePrefix(realm),
      useSecureCookies: config.publicBaseUrl.startsWith("https://"),
      defaultCookieAttributes: {
        httpOnly: true,
        secure: config.publicBaseUrl.startsWith("https://"),
        sameSite: "lax",
        path: basePath,
      },
    },
    onAPIError: {
      // Send unexpected exceptions to the IAM boundary. The router's generic
      // fallback prints raw database statements and their parameters.
      throw: true,
      errorURL: `${basePath}/headless/v1/social/failure`,
    },
    ...(realm.kind === "application" && security.applicationUserLifecycle
      ? {
          databaseHooks: {
            account: {
              create: {
                after: async (account: { userId: string }) => {
                  await security.applicationUserLifecycle!.provisioningRequired({
                    applicationId: realm.applicationId,
                    organizationId: realm.organizationId,
                    applicationUserId: requireLifecycleUserId(account.userId, "account"),
                  });
                },
              },
            },
            session: {
              create: {
                after: async (session: Record<string, unknown>) => {
                  await security.applicationUserLifecycle!.provisioningRequired({
                    applicationId: realm.applicationId,
                    organizationId: realm.organizationId,
                    applicationUserId: requireLifecycleUserId(session.userId, "session"),
                  });
                  await security.applicationUserLifecycle!.registrationCompleted?.({
                    applicationId: realm.applicationId,
                    organizationId: realm.organizationId,
                    applicationUserId: requireLifecycleUserId(session.userId, "session"),
                    sessionId: requireLifecycleUserId(session.id, "session"),
                  });
                },
              },
            },
          },
        }
      : {}),
    verification: { storeIdentifier: delivery.storeIdentifier },
    disabledPaths: ["/token", "/verify-email"],
    hooks: {
      after: createAuthMiddleware(async ({ path, context }) => {
        // A provider session identifies the subject, not a successful IAM admission.
        if (context.newSession?.user.id) {
          identifyAuthActor(realm.id, context.newSession.user.id);
        }
        if (path !== "/oauth2/userinfo") {
          return;
        }
        const info = context.returned;
        if (info && typeof info === "object") {
          // Claims set to null by `customUserInfoClaims` replace a provider value; omit them.
          const claims = info as Record<string, unknown>;
          const absent = ["email", "given_name", "family_name"].filter(
            (key) => claims[key] === null,
          );
          if (absent.length) {
            const publicClaims = { ...claims };
            for (const key of absent) {
              delete publicClaims[key];
            }
            if (absent.includes("email")) {
              delete publicClaims.email_verified;
            }
            context.returned = publicClaims;
          }
        }
      }),
      before: createAuthMiddleware(async ({ path, body, context }) => {
        markProviderEntry(realm.id);
        if (path === "/oauth2/token") {
          assertTokenEndpoint(iamTransactions(db).getCurrent(), realm.id, body, context.options);
          return;
        }
        if (path === "/oauth2/revoke" || path === "/oauth2/introspect") {
          throw new APIError("NOT_FOUND");
        }
        if (path) {
          await beginCredentialOperation(realm.id, path, body);
          delivery.assertIssuance(path);
        }
        if (path === "/verify-email") {
          throw APIError.from("BAD_REQUEST", BASE_ERROR_CODES.INVALID_TOKEN);
        }
        // Better Auth uses a single enabled switch for all password endpoints.
        if (
          (path === "/sign-in/email" && !password.signIn) ||
          (path === "/sign-up/email" && !password.signUp) ||
          ((path === "/reset-password" || path === "/request-password-reset") && !password.reset)
        ) {
          throw new APIError("NOT_FOUND");
        }
        // Direct platform callers also present existing credentials to the provider.
        if (path === "/sign-in/email" && !credentialPassword.safeParse(body?.password).success) {
          throw APIError.from("UNAUTHORIZED", BASE_ERROR_CODES.INVALID_EMAIL_OR_PASSWORD);
        }
      }),
    },
    emailAndPassword: {
      ...(realm.kind === "platform" ? { password: { verify: verifyProviderPassword } } : {}),
      enabled: password.signIn || password.signUp || password.reset,
      disableSignUp: !password.signUp,
      autoSignIn: password.signIn && !policy.requireMfa,
      requireEmailVerification: policy.emailVerificationRequired,
      minPasswordLength: password.minLength,
      maxPasswordLength: password.maxLength,
      revokeSessionsOnPasswordReset: true,
      resetPasswordTokenExpiresIn: APPLICATION_PASSWORD_RESET_TOKEN_TTL_SECONDS,
      ...(password.reset ? { sendResetPassword: delivery.sendResetPassword } : {}),
    },
    ...(policy.emailVerificationEnabled
      ? {
          emailVerification: {
            sendVerificationEmail: delivery.sendVerificationEmail,
            sendOnSignUp: true,
            sendOnSignIn: true,
            expiresIn: APPLICATION_EMAIL_VERIFICATION_TOKEN_TTL_SECONDS,
          },
        }
      : {}),
    socialProviders,
    account: {
      encryptOAuthTokens: true,
      accountLinking,
    },
    session: createSessionOptions(realm, {
      expiresIn: config.sessionTtlSeconds,
      updateAge: Math.min(24 * 60 * 60, config.sessionTtlSeconds),
      freshAge: APPLICATION_SESSION_FRESH_AGE_SECONDS,
    }),
    plugins,
  });
  return Object.assign(instance, {
    proofs: {
      handle: delivery.handle,
      isActiveResetLink: delivery.isActiveResetLink,
      verifyEmail: delivery.verifyEmail,
      issue: delivery.issue,
    },
    exchange(
      request: Request,
      authentication: AuthenticatedApplicationOAuthClient,
      form: URLSearchParams,
    ) {
      return exchangeTokens(
        db,
        config,
        authentication,
        form,
        () => instance.handler(request),
        (body) => instance.api.signRealmTokens({ body }),
        security.liveStateInvalidation,
      );
    },
  });
}

function requireLifecycleUserId(value: unknown, model: "account" | "session"): string {
  if (typeof value !== "string" || value.length === 0) {
    throw new Error(`Application auth ${model} lifecycle user is invalid`);
  }
  return value;
}

function createCommonOptions(
  scope: AuthRealm,
): Pick<BetterAuthOptions, "user" | "rateLimit" | "experimental" | "logger"> {
  return {
    logger: { disabled: true },
    user: {
      additionalFields: {
        realmId: { type: "string", required: false, input: false, returned: false },
        firstName: {
          type: "string",
          required: false,
        },
        lastName: {
          type: "string",
          required: false,
        },
        ...(scope.kind === "platform"
          ? {
              avatarFileId: { type: "string" as const, required: false, input: false },
              locale: { type: "string" as const, required: false, input: false },
            }
          : {}),
        ...(scope.kind === "application"
          ? {
              applicationId: {
                type: "string" as const,
                required: false,
                input: false,
              },
              phoneNumber: {
                type: "string" as const,
                required: false,
                input: false,
              },
              phoneNumberVerified: {
                type: "boolean" as const,
                required: false,
                defaultValue: false,
                input: false,
              },
              syntheticEmail: {
                type: "boolean" as const,
                required: false,
                defaultValue: false,
                input: false,
              },
            }
          : {}),
      },
    },
    // Both public realms use IAM shared limits.
    rateLimit: { enabled: false },
    // Native joins (`advanced.database.joins`) stay off: the scoped Drizzle adapter rejects them.
  };
}

function createSessionOptions(
  scope: AuthRealm,
  overrides?: BetterAuthOptions["session"],
): NonNullable<BetterAuthOptions["session"]> {
  const additionalFields = {
    ...overrides?.additionalFields,
    realmId: { type: "string" as const, required: false, input: false, returned: false },
    ...(scope.kind === "application"
      ? {
          applicationId: {
            type: "string" as const,
            required: false,
            input: false,
          },
        }
      : {}),
  };

  return {
    ...overrides,
    ...(Object.keys(additionalFields).length ? { additionalFields } : {}),
  };
}

function createSocialProviders(
  config: AuthRuntimeConfiguration,
): NonNullable<BetterAuthOptions["socialProviders"]> {
  const providers: NonNullable<BetterAuthOptions["socialProviders"]> = {};
  for (const runtime of config.providers) {
    assertApplicationSocialProviderScopes(runtime.provider, runtime.scopes);
    Object.assign(
      providers,
      createApplicationSocialProviderOptions({
        provider: runtime.provider,
        clientId: runtime.clientId,
        clientSecret: runtime.clientSecret,
        scopes: runtime.scopes,
        disableSignUp: runtime.disableSignUp,
        requireEmailVerification: config.policy.emailVerificationRequired,
      }),
    );
  }
  return providers;
}

function assertApplicationAccountLinkingPolicy(policy: {
  disableImplicitLinking: boolean;
  trustedProviders: readonly ApplicationAuthProviderName[];
}): void {
  if (policy.trustedProviders.length > 0 && !policy.disableImplicitLinking) {
    throw new Error("Trusted social providers require implicit account linking to remain disabled");
  }
}

function createSyntheticPhoneEmail(realmId: string, phone: string, secret: string): string {
  const localPart = createHmac("sha256", secret)
    .update("zaytra:iam:phone-identity:v1\0")
    .update(realmId)
    .update("\0")
    .update(phone)
    .digest("hex");
  return `${localPart}@phone.invalid`;
}

export type Auth = ReturnType<typeof createRealmProvider>;
