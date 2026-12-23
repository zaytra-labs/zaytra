import { readFile } from "node:fs/promises";
import { describe, expect, it } from "@jest/globals";
import YAML from "yaml";
import { bindSurfaceTest } from "../../../../scripts/test-results/surface.js";
import generateOpenApi from "../api/openapi.js";
import {
  APPLICATION_AUTH_FORBIDDEN_ROUTES,
  createEffectiveApplicationAuthRouteManifest,
} from "../auth/applicationAuthRouteManifest.js";
import { authMethodPolicy } from "../auth/authMethods.js";
import { ADMIN_SCOPES } from "../auth/applicationOAuthPolicy.js";
import { ACCOUNT_OPERATIONS, isAccountOperationAvailable } from "../auth/accountCommands.js";

const zaytraTest = bindSurfaceTest(it);
const document = YAML.parse(
  await readFile(new URL("../../docs/application-auth.openapi.yaml", import.meta.url), "utf8"),
);

// Client generators use operationId as the public method name. Pin the HTTP binding separately
// from the generated-vs-published comparison so a coordinated rename also requires review.
for (const [operation, route] of Object.entries({
  exchangeApplicationOAuthToken: "POST /auth/applications/{applicationId}/oauth2/token",
  introspectApplicationOAuthToken: "POST /auth/applications/{applicationId}/oauth2/introspect",
  revokeApplicationOAuthToken: "POST /auth/applications/{applicationId}/oauth2/revoke",
  getApplicationOpenIdUserInfo: "GET /auth/applications/{applicationId}/oauth2/userinfo",
  postApplicationOpenIdUserInfo: "POST /auth/applications/{applicationId}/oauth2/userinfo",
  getApplicationJsonWebKeySet: "GET /auth/applications/{applicationId}/jwks",
  getApplicationHeadlessConfiguration:
    "GET /auth/applications/{applicationId}/headless/v1/configuration",
  startApplicationHeadlessTransaction:
    "POST /auth/applications/{applicationId}/headless/v1/transactions",
  logoutApplicationUserHeadless: "POST /auth/applications/{applicationId}/headless/v1/logout",
  applicationHeadlessAccountSessions:
    "GET /auth/applications/{applicationId}/headless/v1/account/sessions",
  listApplicationUserHeadlessAccountConnections:
    "GET /auth/applications/{applicationId}/headless/v1/account/connections",
  linkApplicationUserHeadlessAccountConnection:
    "POST /auth/applications/{applicationId}/headless/v1/account/connections/link",
  unlinkApplicationUserHeadlessAccountConnection:
    "POST /auth/applications/{applicationId}/headless/v1/account/connections/unlink",
  launchApplicationUserHeadlessAccountConnection:
    "GET /auth/applications/{applicationId}/headless/v1/account/connections/launch",
  returnApplicationUserHeadlessAccountConnection:
    "GET /auth/applications/{applicationId}/headless/v1/account/connections/return",
  applicationHeadlessAccountSessionsRevoke:
    "POST /auth/applications/{applicationId}/headless/v1/account/sessions/revoke",
  applicationHeadlessAccountSessionsRevokeOthers:
    "POST /auth/applications/{applicationId}/headless/v1/account/sessions/revoke-others",
  applicationHeadlessAccountSessionsRevokeAll:
    "POST /auth/applications/{applicationId}/headless/v1/account/sessions/revoke-all",
  applicationHeadlessAccountPasswordChange:
    "POST /auth/applications/{applicationId}/headless/v1/account/password/change",
  applicationHeadlessAccountEmailChange:
    "POST /auth/applications/{applicationId}/headless/v1/account/email/change",
  applicationHeadlessAccountEmailConfirm:
    "POST /auth/applications/{applicationId}/headless/v1/account/email/confirm",
  applicationHeadlessAccountEmailCancel:
    "POST /auth/applications/{applicationId}/headless/v1/account/email/cancel",
  applicationHeadlessAccountPasswordSet:
    "POST /auth/applications/{applicationId}/headless/v1/account/password/set",
  applicationHeadlessAccountProfileUpdate:
    "POST /auth/applications/{applicationId}/headless/v1/account/profile/update",
  signInApplicationUserHeadlessPassword:
    "POST /auth/applications/{applicationId}/headless/v1/transactions/{transaction}/password/sign-in",
  signUpApplicationUserHeadlessPassword:
    "POST /auth/applications/{applicationId}/headless/v1/transactions/{transaction}/password/sign-up",
  requestApplicationUserHeadlessPasswordReset:
    "POST /auth/applications/{applicationId}/headless/v1/transactions/{transaction}/password/forgot",
  resetApplicationUserHeadlessPassword:
    "POST /auth/applications/{applicationId}/headless/v1/password/reset",
  openApplicationUserHeadlessPasswordResetLink:
    "GET /auth/applications/{applicationId}/headless/v1/password/reset-link",
  resendApplicationUserHeadlessVerificationEmail:
    "POST /auth/applications/{applicationId}/headless/v1/transactions/{transaction}/email-verification/resend",
  openApplicationUserHeadlessEmailVerificationLink:
    "GET /auth/applications/{applicationId}/headless/v1/email-verification/link",
  sendApplicationUserHeadlessEmailOtp:
    "POST /auth/applications/{applicationId}/headless/v1/transactions/{transaction}/email-otp/send",
  verifyApplicationUserHeadlessEmailOtp:
    "POST /auth/applications/{applicationId}/headless/v1/transactions/{transaction}/email-otp/verify",
  sendApplicationUserHeadlessPhoneOtp:
    "POST /auth/applications/{applicationId}/headless/v1/transactions/{transaction}/phone-otp/send",
  verifyApplicationUserHeadlessPhoneOtp:
    "POST /auth/applications/{applicationId}/headless/v1/transactions/{transaction}/phone-otp/verify",
  startApplicationUserHeadlessSocial:
    "POST /auth/applications/{applicationId}/headless/v1/transactions/{transaction}/social/start",
  launchApplicationUserHeadlessSocial:
    "GET /auth/applications/{applicationId}/headless/v1/social/launch",
  completeApplicationUserHeadlessSocialError:
    "GET /auth/applications/{applicationId}/headless/v1/social/error",
  getApplicationSocialCallbackGoogle: "GET /auth/applications/{applicationId}/callback/google",
  postApplicationSocialCallbackGoogle: "POST /auth/applications/{applicationId}/callback/google",
  getApplicationSocialCallbackFacebook: "GET /auth/applications/{applicationId}/callback/facebook",
  postApplicationSocialCallbackFacebook:
    "POST /auth/applications/{applicationId}/callback/facebook",
  platformexchangeOAuthToken: "POST /auth/platform/oauth2/token",
  platformintrospectOAuthToken: "POST /auth/platform/oauth2/introspect",
  platformrevokeOAuthToken: "POST /auth/platform/oauth2/revoke",
  platformgetOpenIdUserInfo: "GET /auth/platform/oauth2/userinfo",
  platformpostOpenIdUserInfo: "POST /auth/platform/oauth2/userinfo",
  platformgetJsonWebKeySet: "GET /auth/platform/jwks",
  platformgetHeadlessConfiguration: "GET /auth/platform/headless/v1/configuration",
  platformstartHeadlessTransaction: "POST /auth/platform/headless/v1/transactions",
  platformlogoutUserHeadless: "POST /auth/platform/headless/v1/logout",
  platformHeadlessAccountSessions: "GET /auth/platform/headless/v1/account/sessions",
  platformverifySecondFactor:
    "POST /auth/platform/headless/v1/transactions/{transaction}/two-factor/verify",
  platformHeadlessAccountTwoFactorEnable:
    "POST /auth/platform/headless/v1/account/two-factor/enable",
  platformHeadlessAccountTwoFactorConfirm:
    "POST /auth/platform/headless/v1/account/two-factor/confirm",
  platformHeadlessAccountTwoFactorDisable:
    "POST /auth/platform/headless/v1/account/two-factor/disable",
  platformgetIssuerRelativeOAuthMetadata:
    "GET /auth/platform/.well-known/oauth-authorization-server",
  platformgetOpenIdConfiguration: "GET /auth/platform/.well-known/openid-configuration",
  platformHeadlessAccountSessionsRevoke: "POST /auth/platform/headless/v1/account/sessions/revoke",
  platformHeadlessAccountSessionsRevokeOthers:
    "POST /auth/platform/headless/v1/account/sessions/revoke-others",
  platformHeadlessAccountSessionsRevokeAll:
    "POST /auth/platform/headless/v1/account/sessions/revoke-all",
  platformHeadlessAccountPasswordChange: "POST /auth/platform/headless/v1/account/password/change",
  platformHeadlessAccountEmailChange: "POST /auth/platform/headless/v1/account/email/change",
  platformHeadlessAccountEmailConfirm: "POST /auth/platform/headless/v1/account/email/confirm",
  platformHeadlessAccountEmailCancel: "POST /auth/platform/headless/v1/account/email/cancel",
  platformHeadlessAccountPasswordSet: "POST /auth/platform/headless/v1/account/password/set",
  platformsignInUserHeadlessPassword:
    "POST /auth/platform/headless/v1/transactions/{transaction}/password/sign-in",
  platformsignUpUserHeadlessPassword:
    "POST /auth/platform/headless/v1/transactions/{transaction}/password/sign-up",
  platformrequestUserHeadlessPasswordReset:
    "POST /auth/platform/headless/v1/transactions/{transaction}/password/forgot",
  platformresetUserHeadlessPassword: "POST /auth/platform/headless/v1/password/reset",
  platformopenUserHeadlessPasswordResetLink: "GET /auth/platform/headless/v1/password/reset-link",
  platformresendUserHeadlessVerificationEmail:
    "POST /auth/platform/headless/v1/transactions/{transaction}/email-verification/resend",
  platformopenUserHeadlessEmailVerificationLink:
    "GET /auth/platform/headless/v1/email-verification/link",
  platformsendUserHeadlessEmailOtp:
    "POST /auth/platform/headless/v1/transactions/{transaction}/email-otp/send",
  platformverifyUserHeadlessEmailOtp:
    "POST /auth/platform/headless/v1/transactions/{transaction}/email-otp/verify",
  platformgetOAuthAuthorizationServerMetadata:
    "GET /.well-known/oauth-authorization-server/auth/platform",
  opsexchangeOAuthToken: "POST /auth/ops/oauth2/token",
  opsintrospectOAuthToken: "POST /auth/ops/oauth2/introspect",
  opsrevokeOAuthToken: "POST /auth/ops/oauth2/revoke",
  opsgetOpenIdUserInfo: "GET /auth/ops/oauth2/userinfo",
  opspostOpenIdUserInfo: "POST /auth/ops/oauth2/userinfo",
  opsgetJsonWebKeySet: "GET /auth/ops/jwks",
  opsgetHeadlessConfiguration: "GET /auth/ops/headless/v1/configuration",
  opsstartHeadlessTransaction: "POST /auth/ops/headless/v1/transactions",
  opslogoutUserHeadless: "POST /auth/ops/headless/v1/logout",
  opsHeadlessAccountSessions: "GET /auth/ops/headless/v1/account/sessions",
  opsverifySecondFactor: "POST /auth/ops/headless/v1/transactions/{transaction}/two-factor/verify",
  opsHeadlessAccountTwoFactorEnable: "POST /auth/ops/headless/v1/account/two-factor/enable",
  opsHeadlessAccountTwoFactorConfirm: "POST /auth/ops/headless/v1/account/two-factor/confirm",
  opsHeadlessAccountTwoFactorDisable: "POST /auth/ops/headless/v1/account/two-factor/disable",
  opsgetIssuerRelativeOAuthMetadata: "GET /auth/ops/.well-known/oauth-authorization-server",
  opsgetOpenIdConfiguration: "GET /auth/ops/.well-known/openid-configuration",
  opsHeadlessAccountSessionsRevoke: "POST /auth/ops/headless/v1/account/sessions/revoke",
  opsHeadlessAccountSessionsRevokeOthers:
    "POST /auth/ops/headless/v1/account/sessions/revoke-others",
  opsHeadlessAccountSessionsRevokeAll: "POST /auth/ops/headless/v1/account/sessions/revoke-all",
  opsHeadlessAccountPasswordChange: "POST /auth/ops/headless/v1/account/password/change",
  opsHeadlessAccountEmailChange: "POST /auth/ops/headless/v1/account/email/change",
  opsHeadlessAccountEmailConfirm: "POST /auth/ops/headless/v1/account/email/confirm",
  opsHeadlessAccountEmailCancel: "POST /auth/ops/headless/v1/account/email/cancel",
  opsHeadlessAccountPasswordSet: "POST /auth/ops/headless/v1/account/password/set",
  opssignInUserHeadlessPassword:
    "POST /auth/ops/headless/v1/transactions/{transaction}/password/sign-in",
  opssignUpUserHeadlessPassword:
    "POST /auth/ops/headless/v1/transactions/{transaction}/password/sign-up",
  opsrequestUserHeadlessPasswordReset:
    "POST /auth/ops/headless/v1/transactions/{transaction}/password/forgot",
  opsresetUserHeadlessPassword: "POST /auth/ops/headless/v1/password/reset",
  opsopenUserHeadlessPasswordResetLink: "GET /auth/ops/headless/v1/password/reset-link",
  opsresendUserHeadlessVerificationEmail:
    "POST /auth/ops/headless/v1/transactions/{transaction}/email-verification/resend",
  opsopenUserHeadlessEmailVerificationLink: "GET /auth/ops/headless/v1/email-verification/link",
  opssendUserHeadlessEmailOtp:
    "POST /auth/ops/headless/v1/transactions/{transaction}/email-otp/send",
  opsverifyUserHeadlessEmailOtp:
    "POST /auth/ops/headless/v1/transactions/{transaction}/email-otp/verify",
  opsgetOAuthAuthorizationServerMetadata: "GET /.well-known/oauth-authorization-server/auth/ops",
  acceptOperatorInvitation: "POST /auth/platform/operator-invitations/accept",
  requestPlatformEmailVerification: "POST /auth/platform/email/request",
  confirmPlatformEmailVerification: "POST /auth/platform/email/confirm",
})) {
  zaytraTest({ surface: operation, title: route }, () => {
    const [method, path] = route.split(" ");
    const endpoint = document.paths[path][method.toLowerCase()];
    expect(endpoint.operationId).toBe(operation);
    expect(Object.keys(endpoint.responses).some((status) => /^[23]\d\d$/.test(status))).toBe(true);
  });
}

describe("Published realm authentication contract", () => {
  it("is reproducible and exactly covers both public manifests without library session endpoints", async () => {
    const generated = await generateOpenApi();
    expect(document).toEqual(generated["docs/application-auth.openapi.yaml"]);
    for (const operation of ["request", "confirm"]) {
      const responses = document.paths["/auth/platform/email/" + operation].post.responses;
      expect(responses["429"]).toEqual({ $ref: "#/components/responses/RateLimitError" });
      expect(responses["503"]).toBeDefined();
    }
    const limited = document.components.responses.RateLimitError;
    expect(limited.headers["Retry-After"].schema.minimum).toBe(1);
    expect(limited.content["application/json"].example.error).toBe("slow_down");
    const unavailable = document.paths["/auth/platform/email/request"].post.responses["503"];
    expect(unavailable.headers["Retry-After"]).toBeDefined();
    expect(unavailable.content["application/json"].examples.temporary.value.error).toBe(
      "temporarily_unavailable",
    );
    const routes = new Set<string>([
      "POST /auth/platform/operator-invitations/accept",
      "POST /auth/platform/email/request",
      "POST /auth/platform/email/confirm",
    ]);
    for (const route of ["application", "platform", "ops"] as const) {
      const kind = route === "ops" ? "platform" : route;
      const application = kind === "application";
      const base = application ? "/auth/applications/{applicationId}" : "/auth/" + route;
      const policy = authMethodPolicy(
        kind,
        {
          registrationMode: "open",
          emailVerificationRequired: true,
          passwordSignInEnabled: true,
          passwordSignUpEnabled: true,
          passwordResetEnabled: true,
          emailOtpSignInEnabled: true,
          emailOtpSignUpEnabled: application,
          phoneOtpSignInEnabled: application,
          phoneOtpSignUpEnabled: application,
        },
        { verification: true, reset: true, emailOtp: true, sms: application },
        application
          ? [
              { provider: "google", enabled: true },
              { provider: "facebook", enabled: true },
            ]
          : [],
      );
      if (!application) {
        routes.add("GET /.well-known/oauth-authorization-server" + base);
      }
      for (const { method, path } of createEffectiveApplicationAuthRouteManifest(policy)
        .allowedRoutes) {
        routes.add(method + " " + base + path);
      }
      for (const { method, path } of APPLICATION_AUTH_FORBIDDEN_ROUTES) {
        expect(document.paths[base + path]?.[method.toLowerCase()]).toBeUndefined();
      }
      const reset = document.paths[base + "/headless/v1/password/reset-link"].get;
      expect(reset.parameters).toContainEqual(
        expect.objectContaining({ name: "token", in: "query" }),
      );
      expect(reset.responses.default.$ref).toBe("#/components/responses/ApplicationAuthError");
      const revoke = document.paths[base + "/oauth2/revoke"].post;
      expect(revoke.description).toContain("unsupported_token_type");
      expect(revoke.responses["400"].content["application/json"].example.error).toBe(
        "unsupported_token_type",
      );
      expect(revoke.responses["503"]).toBeDefined();
      for (const [operation, { scope }] of Object.entries(ACCOUNT_OPERATIONS)) {
        const path = base + "/headless/v1/account/" + operation;
        if (!isAccountOperationAvailable(kind, operation as keyof typeof ACCOUNT_OPERATIONS)) {
          expect(document.paths[path]).toBeUndefined();
          continue;
        }
        const description = document.paths[path][operation === "sessions" ? "get" : "post"];
        expect(description["x-required-scope"]).toBe(scope);
        expect(description.security).toEqual([{ oauthClientBasic: [] }]);
      }
    }
    const documented = Object.entries(document.paths).flatMap(([path, value]) =>
      Object.keys(value as object).map((method) => method.toUpperCase() + " " + path),
    );
    expect(new Set(documented)).toEqual(routes);
    expect(
      Object.keys(document.paths).filter(
        (path) => path.startsWith("/auth/platform/") && path.includes("account/connections"),
      ),
    ).toEqual([]);
    const metadata = document.components.schemas.PlatformAuthorizationServerMetadata.properties;
    expect(metadata.scopes_supported.items.enum).toEqual(ADMIN_SCOPES);
    expect(metadata.zaytra_revocation_token_types_supported.items.enum).toEqual(["refresh_token"]);
    const application = document.components.schemas.AuthorizationServerMetadata.properties;
    expect(application.revocation_endpoint_auth_methods_supported.items.enum).toEqual([
      "client_secret_basic",
    ]);
    expect(application.introspection_endpoint_auth_methods_supported.items.enum).not.toContain(
      "none",
    );
    for (const endpoint of ["token", "introspection", "revocation"]) {
      expect(metadata[endpoint + "_endpoint_auth_methods_supported"].items.enum).toEqual([
        "client_secret_basic",
      ]);
    }
    expect(document.components.schemas.PlatformNewPassword.minLength).toBe(8);
    expect(document.components.schemas.NewPassword.minLength).toBe(10);
  });
});
