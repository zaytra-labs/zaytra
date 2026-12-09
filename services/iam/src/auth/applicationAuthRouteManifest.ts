import {
  parseApplicationAuthProviderName,
  type ApplicationAuthProviderName,
} from "./applicationSocialProviders.js";
import type { EffectiveApplicationAuthPolicy } from "./applicationAuthConfiguration.js";
import { APPLICATION_AUTH_UI_STYLE_PATH } from "../api/http/application-auth/ui/assets.js";

export type ApplicationAuthHttpMethod = "GET" | "POST";

export interface ApplicationAuthRouteManifestEntry {
  method: ApplicationAuthHttpMethod;
  path: string;
  pathKind: "exact" | "reset-token" | "social-callback" | "headless-transaction";
}

export interface EffectiveApplicationAuthRouteManifest {
  version: "better-auth-1.7.30+oauth-provider-1.7.30";
  allowedRoutes: readonly ApplicationAuthRouteManifestEntry[];
  allowedSocialProviders: readonly ApplicationAuthProviderName[];
}

const OAUTH_PROTOCOL_ROUTES: readonly ApplicationAuthRouteManifestEntry[] = [
  exact("GET", "/.well-known/oauth-authorization-server"),
  exact("GET", "/.well-known/openid-configuration"),
  exact("GET", "/oauth2/authorize"),
  exact("POST", "/oauth2/consent"),
  exact("POST", "/oauth2/continue"),
  exact("POST", "/oauth2/token"),
  exact("POST", "/oauth2/introspect"),
  exact("POST", "/oauth2/revoke"),
  exact("GET", "/oauth2/userinfo"),
  exact("POST", "/oauth2/userinfo"),
  exact("GET", "/oauth2/end-session"),
  exact("GET", "/jwks"),
];

const HOSTED_UI_BASE_ROUTES: readonly ApplicationAuthRouteManifestEntry[] = [
  exact("GET", "/login"),
  exact("GET", "/consent"),
  exact("POST", "/consent"),
  exact("GET", "/logout"),
  exact("POST", "/logout"),
  exact("GET", "/error"),
  exact("GET", "/verification-pending"),
  exact("GET", "/verified"),
  exact("GET", "/account-created"),
  exact("GET", "/account/connections"),
  exact("POST", "/account/connections/link"),
  exact("POST", "/account/connections/unlink"),
  exact("GET", APPLICATION_AUTH_UI_STYLE_PATH),
];

const SESSION_ROUTES: readonly ApplicationAuthRouteManifestEntry[] = [
  exact("GET", "/list-sessions"),
  exact("POST", "/revoke-session"),
  exact("POST", "/sign-out"),
];

/** Placeholder of the opaque transaction id in `headless-transaction` routes. */
export const HEADLESS_TRANSACTION_PLACEHOLDER = "{transaction}";
export const HEADLESS_BASE_PATH = "/headless/v1";
export const HEADLESS_PASSWORD_RESET_LINK_PATH = `${HEADLESS_BASE_PATH}/password/reset-link`;
export const HEADLESS_EMAIL_VERIFICATION_LINK_PATH = `${HEADLESS_BASE_PATH}/email-verification/link`;

const HEADLESS_BASE_ROUTES: readonly ApplicationAuthRouteManifestEntry[] = [
  exact("GET", `${HEADLESS_BASE_PATH}/configuration`),
  exact("POST", `${HEADLESS_BASE_PATH}/transactions`),
  exact("POST", `${HEADLESS_BASE_PATH}/logout`),
  // Account connections of a signed-in user, like the hosted `/account/connections`.
  exact("GET", `${HEADLESS_BASE_PATH}/account/connections`),
  exact("POST", `${HEADLESS_BASE_PATH}/account/connections/link`),
  exact("POST", `${HEADLESS_BASE_PATH}/account/connections/unlink`),
  exact("GET", `${HEADLESS_BASE_PATH}/account/connections/launch`),
  exact("GET", `${HEADLESS_BASE_PATH}/account/connections/return`),
];

/**
 * Paths which must remain denied even though the installed plugins own them.
 *
 * Credential-accepting Better Auth JSON routes are included: hosted UI calls
 * them in-process and the headless API is the only HTTP entry point that
 * accepts credentials from a custom UI (through a confidential client).
 */
export const APPLICATION_AUTH_FORBIDDEN_ROUTES: readonly ApplicationAuthRouteManifestEntry[] = [
  exact("POST", "/sign-in/email"),
  exact("POST", "/sign-up/email"),
  exact("POST", "/email-otp/send-verification-otp"),
  exact("POST", "/sign-in/email-otp"),
  exact("POST", "/phone-number/send-otp"),
  exact("POST", "/phone-number/verify"),
  exact("POST", "/sign-in/social"),
  exact("POST", "/request-password-reset"),
  exact("POST", "/reset-password"),
  exact("POST", "/send-verification-email"),
  exact("GET", "/oauth2/public-client"),
  exact("POST", "/oauth2/public-client-prelogin"),
  exact("POST", "/oauth2/register"),
  exact("POST", "/oauth2/create-client"),
  exact("GET", "/oauth2/get-client"),
  exact("GET", "/oauth2/get-clients"),
  exact("POST", "/oauth2/update-client"),
  exact("POST", "/oauth2/client/rotate-secret"),
  exact("POST", "/oauth2/delete-client"),
  exact("GET", "/oauth2/get-consent"),
  exact("GET", "/oauth2/get-consents"),
  exact("POST", "/oauth2/update-consent"),
  exact("POST", "/oauth2/delete-consent"),
  exact("POST", "/email-otp/check-verification-otp"),
  exact("POST", "/email-otp/verify-email"),
  exact("POST", "/email-otp/request-password-reset"),
  exact("POST", "/email-otp/reset-password"),
  exact("POST", "/forget-password/email-otp"),
  exact("POST", "/email-otp/request-email-change"),
  exact("POST", "/email-otp/change-email"),
  exact("POST", "/sign-in/phone-number"),
  exact("POST", "/phone-number/request-password-reset"),
  exact("POST", "/phone-number/reset-password"),
  exact("POST", "/link-social"),
  exact("GET", "/list-accounts"),
  exact("POST", "/unlink-account"),
  exact("GET", "/token"),
];

export function createEffectiveApplicationAuthRouteManifest(input: {
  policy: EffectiveApplicationAuthPolicy;
  emailVerificationEnabled: boolean;
  enabledSocialProviders: readonly ApplicationAuthProviderName[];
}): EffectiveApplicationAuthRouteManifest {
  const enabledSocialProviders = input.enabledSocialProviders.map(parseApplicationAuthProviderName);
  if (new Set(enabledSocialProviders).size !== enabledSocialProviders.length) {
    throw new Error("Enabled application social providers are duplicated");
  }
  const allowedRoutes = [
    ...OAUTH_PROTOCOL_ROUTES,
    ...HOSTED_UI_BASE_ROUTES,
    ...SESSION_ROUTES,
    ...HEADLESS_BASE_ROUTES,
  ];

  if (input.policy.passwordSignInAllowed) {
    allowedRoutes.push(exact("POST", "/login/password"));
  }
  if (input.policy.passwordSignInAllowed || input.policy.passwordSignUpAllowed) {
    // Sign-up answers `signup_disabled` itself when only sign-in is allowed.
    allowedRoutes.push(headlessStep("password/sign-in"), headlessStep("password/sign-up"));
  }
  if (input.policy.passwordSignUpAllowed) {
    allowedRoutes.push(exact("GET", "/signup"), exact("POST", "/signup/password"));
  }
  if (input.policy.passwordResetAllowed) {
    allowedRoutes.push(
      headlessStep("password/forgot"),
      exact("POST", `${HEADLESS_BASE_PATH}/password/reset`),
      exact("GET", HEADLESS_PASSWORD_RESET_LINK_PATH),
    );
    allowedRoutes.push(
      exact("GET", "/password/forgot"),
      exact("POST", "/password/forgot"),
      exact("GET", "/password/reset"),
      exact("POST", "/password/reset"),
      {
        method: "GET",
        path: "/reset-password/:token",
        pathKind: "reset-token",
      },
    );
  }
  if (input.emailVerificationEnabled) {
    allowedRoutes.push(
      exact("POST", "/verification/resend"),
      exact("GET", "/verify-email"),
      headlessStep("email-verification/resend"),
      exact("GET", HEADLESS_EMAIL_VERIFICATION_LINK_PATH),
    );
  }
  if (input.policy.emailOtpSignInAllowed) {
    allowedRoutes.push(
      exact("GET", "/email-otp"),
      exact("POST", "/email-otp/request"),
      exact("GET", "/email-otp/verify"),
      exact("POST", "/email-otp/verify"),
      headlessStep("email-otp/send"),
      headlessStep("email-otp/verify"),
    );
  }
  if (input.policy.phoneOtpSignInAllowed) {
    allowedRoutes.push(
      exact("GET", "/phone-otp"),
      exact("POST", "/phone-otp/request"),
      exact("GET", "/phone-otp/verify"),
      exact("POST", "/phone-otp/verify"),
      headlessStep("phone-otp/send"),
      headlessStep("phone-otp/verify"),
    );
  }
  if (enabledSocialProviders.length > 0) {
    allowedRoutes.push(exact("POST", "/login/social"));
    allowedRoutes.push(
      headlessStep("social/start"),
      exact("GET", `${HEADLESS_BASE_PATH}/social/launch`),
      exact("GET", `${HEADLESS_BASE_PATH}/social/error`),
    );
    for (const provider of enabledSocialProviders) {
      allowedRoutes.push(
        {
          method: "GET",
          path: `/callback/${provider}`,
          pathKind: "social-callback",
        },
        {
          method: "POST",
          path: `/callback/${provider}`,
          pathKind: "social-callback",
        },
      );
    }
  }

  return Object.freeze({
    version: "better-auth-1.7.30+oauth-provider-1.7.30",
    allowedRoutes: Object.freeze(allowedRoutes.map((route) => Object.freeze({ ...route }))),
    allowedSocialProviders: Object.freeze([...enabledSocialProviders]),
  });
}

function headlessStep(step: string): ApplicationAuthRouteManifestEntry {
  return {
    method: "POST",
    path: `${HEADLESS_BASE_PATH}/transactions/${HEADLESS_TRANSACTION_PLACEHOLDER}/${step}`,
    pathKind: "headless-transaction",
  };
}

function exact(method: ApplicationAuthHttpMethod, path: string): ApplicationAuthRouteManifestEntry {
  return { method, path, pathKind: "exact" };
}
