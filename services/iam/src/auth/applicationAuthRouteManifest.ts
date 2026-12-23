import { ACCOUNT_OPERATIONS, isAccountOperationAvailable } from "./accountCommands.js";
import {
  APPLICATION_AUTH_PROVIDER_NAMES,
  type ApplicationAuthProviderName,
} from "./applicationSocialProviders.js";
import type { AuthMethodPolicy } from "./authMethods.js";
export type ApplicationAuthHttpMethod = "GET" | "POST";

export interface ApplicationAuthRouteManifestEntry {
  method: ApplicationAuthHttpMethod;
  path: string;
  pathKind: "exact" | "social-callback" | "headless-transaction";
}

export interface EffectiveApplicationAuthRouteManifest {
  version: "better-auth-1.7.30+oauth-provider-1.7.30";
  allowedRoutes: readonly ApplicationAuthRouteManifestEntry[];
  allowedSocialProviders: readonly ApplicationAuthProviderName[];
}

const OAUTH_PROTOCOL_ROUTES: readonly ApplicationAuthRouteManifestEntry[] = [
  exact("POST", "/oauth2/token"),
  exact("POST", "/oauth2/introspect"),
  exact("POST", "/oauth2/revoke"),
  exact("GET", "/oauth2/userinfo"),
  exact("POST", "/oauth2/userinfo"),
  exact("GET", "/jwks"),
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
  exact("GET", `${HEADLESS_BASE_PATH}/account/sessions`),
];

/**
 * Paths which must remain denied even though the installed plugins own them.
 *
 * Only confidential headless clients may submit credentials over HTTP.
 */
export const APPLICATION_AUTH_FORBIDDEN_ROUTES: readonly ApplicationAuthRouteManifestEntry[] = [
  exact("GET", "/get-session"),
  exact("GET", "/list-sessions"),
  exact("POST", "/revoke-session"),
  exact("POST", "/sign-out"),
  exact("POST", "/two-factor/get-totp-uri"),
  exact("POST", "/two-factor/send-otp"),
  exact("POST", "/two-factor/verify-otp"),
  exact("POST", "/two-factor/enable"),
  exact("POST", "/two-factor/disable"),
  exact("POST", "/two-factor/verify-totp"),
  exact("POST", "/two-factor/verify-backup-code"),
  exact("POST", "/two-factor/generate-backup-codes"),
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

export function createEffectiveApplicationAuthRouteManifest(
  policy: AuthMethodPolicy,
): EffectiveApplicationAuthRouteManifest {
  const { password, emailOtp, phoneOtp, social } = policy.methods;
  return buildRouteManifest({
    kind: policy.kind,
    password,
    emailOtp: emailOtp.signIn,
    phoneOtp: phoneOtp.signIn,
    emailVerification: policy.emailVerificationEnabled,
    enabledSocialProviders: social.map(({ provider }) => provider),
  });
}

// Only for rejecting unknown routes before loading a realm. The effective
// manifest still authorizes each request against its own enabled methods.
const allMethods = {
  password: { signIn: true, signUp: true, reset: true },
  emailOtp: true,
  phoneOtp: true,
  emailVerification: true,
  enabledSocialProviders: APPLICATION_AUTH_PROVIDER_NAMES,
};
export const ALL_APPLICATION_AUTH_ROUTES = buildRouteManifest({
  ...allMethods,
  kind: "application",
});
export const ALL_PLATFORM_AUTH_ROUTES = buildRouteManifest({
  ...allMethods,
  kind: "platform",
  phoneOtp: false,
});

function buildRouteManifest({
  kind,
  password,
  emailOtp,
  phoneOtp,
  emailVerification,
  enabledSocialProviders,
}: {
  kind: AuthMethodPolicy["kind"];
  password: Pick<AuthMethodPolicy["methods"]["password"], "signIn" | "signUp" | "reset">;
  emailOtp: boolean;
  phoneOtp: boolean;
  emailVerification: boolean;
  enabledSocialProviders: readonly ApplicationAuthProviderName[];
}): EffectiveApplicationAuthRouteManifest {
  const allowedRoutes = [...OAUTH_PROTOCOL_ROUTES, ...HEADLESS_BASE_ROUTES];

  if (kind === "platform") {
    if (password.signIn) {
      allowedRoutes.push(
        headlessStep("two-factor/verify"),
        exact("POST", HEADLESS_BASE_PATH + "/account/two-factor/enable"),
        exact("POST", HEADLESS_BASE_PATH + "/account/two-factor/confirm"),
        exact("POST", HEADLESS_BASE_PATH + "/account/two-factor/disable"),
      );
    }
    allowedRoutes.push(
      exact("GET", "/.well-known/oauth-authorization-server"),
      exact("GET", "/.well-known/openid-configuration"),
    );
  } else {
    // Existing links remain manageable when a provider no longer accepts new sign-ins.
    allowedRoutes.push(
      exact("GET", `${HEADLESS_BASE_PATH}/account/connections`),
      exact("POST", `${HEADLESS_BASE_PATH}/account/connections/link`),
      exact("POST", `${HEADLESS_BASE_PATH}/account/connections/unlink`),
      exact("GET", `${HEADLESS_BASE_PATH}/account/connections/launch`),
      exact("GET", `${HEADLESS_BASE_PATH}/account/connections/return`),
    );
  }
  for (const operation of Object.keys(ACCOUNT_OPERATIONS) as (keyof typeof ACCOUNT_OPERATIONS)[]) {
    // Two-factor routes are added above, only where password sign-in is enabled.
    if (
      operation !== "sessions" &&
      !operation.startsWith("two-factor/") &&
      isAccountOperationAvailable(kind, operation)
    ) {
      allowedRoutes.push(exact("POST", `${HEADLESS_BASE_PATH}/account/${operation}`));
    }
  }
  if (password.signIn) {
    allowedRoutes.push(headlessStep("password/sign-in"));
  }
  if (password.signUp || password.signIn) {
    // When registration is closed, Headless still returns its documented signup_disabled.
    allowedRoutes.push(headlessStep("password/sign-up"));
  }
  if (password.reset) {
    allowedRoutes.push(
      headlessStep("password/forgot"),
      exact("POST", `${HEADLESS_BASE_PATH}/password/reset`),
      exact("GET", HEADLESS_PASSWORD_RESET_LINK_PATH),
    );
  }
  if (emailVerification) {
    allowedRoutes.push(
      headlessStep("email-verification/resend"),
      exact("GET", HEADLESS_EMAIL_VERIFICATION_LINK_PATH),
    );
  }
  if (emailOtp) {
    allowedRoutes.push(headlessStep("email-otp/send"), headlessStep("email-otp/verify"));
  }
  if (phoneOtp) {
    allowedRoutes.push(headlessStep("phone-otp/send"), headlessStep("phone-otp/verify"));
  }
  if (enabledSocialProviders.length > 0) {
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
