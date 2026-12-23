import { describe, expect, it } from "@jest/globals";
import { consoleLogger } from "@zaytra/service-runtime";
import { ALL_PLATFORM_AUTH_ROUTES } from "../auth/applicationAuthRouteManifest.js";
import { testKeyring } from "./support/realmFactory.js";
import { authMethodPolicy, authStepSchema, isAuthStepEnabled } from "../auth/authMethods.js";
import { realmCookiePrefix, type AuthRealm } from "../auth/AuthScope.js";
import { ApplicationAuthSecretService } from "../services/ApplicationAuthSecretService.js";
import {
  ApplicationAuthRateLimiter,
  InMemoryApplicationAuthRateLimitAdapter,
} from "../services/ApplicationAuthRateLimiter.js";
import {
  ApplicationAuthAuditService,
  type ApplicationAuthAuditEvent,
} from "../services/ApplicationAuthAuditService.js";

const platform: AuthRealm = { kind: "platform", id: "realm-system" };
const app: AuthRealm = {
  kind: "application",
  id: "realm-first",
  organizationId: "org",
  applicationId: "app",
};
const replacement: AuthRealm = { ...app, id: "realm-second" };
const settings = {
  registrationMode: "open",
  passwordSignInEnabled: true,
  passwordSignUpEnabled: true,
  passwordResetEnabled: true,
  emailVerificationRequired: true,
  emailOtpSignInEnabled: true,
  emailOtpSignUpEnabled: true,
  phoneOtpSignInEnabled: true,
  phoneOtpSignUpEnabled: true,
} as const;
const delivery = { verification: true, reset: true, sms: true, emailOtp: true };
describe("SC-7zrt realm capabilities and separation", () => {
  it("separates enrollment, required verification and working transports", () => {
    const offline = authMethodPolicy(
      "application",
      settings,
      { verification: false, reset: false, sms: false, emailOtp: false },
      [
        { provider: "facebook", enabled: true },
        { provider: "google", enabled: true },
      ],
    );
    expect(offline.methods.social).toEqual([
      { provider: "facebook", signUp: false },
      { provider: "google", signUp: true },
    ]);
    expect(offline.methods.password).toMatchObject({ signIn: true, signUp: false, reset: false });
    expect(isAuthStepEnabled(offline, "email-otp/send")).toBe(false);
    expect(isAuthStepEnabled(offline, "phone-otp/verify")).toBe(false);
    const existing = authMethodPolicy(
      "application",
      { ...settings, registrationMode: "disabled" },
      delivery,
      [{ provider: "google", enabled: true }],
    );
    expect(existing.methods.emailOtp).toMatchObject({ signIn: true, signUp: false });
    expect(existing.methods.phoneOtp).toMatchObject({ signIn: true, signUp: false });
    expect(existing.methods.social).toEqual([{ provider: "google", signUp: false }]);
    const platformPolicy = authMethodPolicy("platform", settings, delivery, []);
    expect(platformPolicy.methods.phoneOtp).toMatchObject({ signIn: false, signUp: false });
    expect(
      ALL_PLATFORM_AUTH_ROUTES.allowedRoutes.some(({ path }) => path.includes("/phone-otp/")),
    ).toBe(false);
    expect(platformPolicy.methods.password).toMatchObject({ minLength: 8, maxLength: 128 });
    const appPolicy = authMethodPolicy("application", settings, delivery, []);
    for (const [policy, min] of [
      [platformPolicy, 8],
      [appPolicy, 10],
    ] as const) {
      const schema = authStepSchema(policy);
      const password = "a".repeat(min);
      const signup = {
        kind: "password/sign-up",
        email: "test@example.test",
        firstName: "A",
        password,
      };
      const reset = { kind: "password/reset", token: "x".repeat(32), password };
      for (const value of [signup, reset]) {
        expect(schema.safeParse(value).success).toBe(true);
        expect(schema.safeParse({ ...value, password: password.slice(1) }).success).toBe(false);
        expect(schema.safeParse({ ...value, password: "1".repeat(129) }).success).toBe(false);
      }
    }
  });

  it("SC-7zrt isolates cookie names, purpose signatures, encrypted rows, identity buckets and redacted actors", async () => {
    const ring = testKeyring();
    const secrets = new ApplicationAuthSecretService(ring);
    const realms = [platform, app, replacement];
    expect(new Set(realms.map(realmCookiePrefix)).size).toBe(3);
    const signatures = realms.flatMap((realm) => [
      secrets.derivePurposeSecret(realm, 1, "headless-password-reset"),
      secrets.derivePurposeSecret(realm, 1, "headless-email-verification"),
      secrets.derivePurposeSecret(realm, 2, "headless-password-reset"),
    ]);
    expect(new Set(signatures).size).toBe(9);
    const row = { realmId: app.id, model: "jwks", rowId: "one", field: "privateKey" } as const;
    const encrypted = ring.encrypt("fixture", row);
    expect(() => ring.decrypt(encrypted, { ...row, realmId: replacement.id })).toThrow();
    const limiter = new ApplicationAuthRateLimiter(new InMemoryApplicationAuthRateLimitAdapter());
    const limit = (realm: AuthRealm) =>
      limiter.assertEmailOtpRequest({
        realmId: realm.id,
        normalizedEmail: "same@example.test",
        ip: "192.0.2.1",
        secret: "fixture",
      });
    await limit(app);
    await expect(limit(app)).rejects.toMatchObject({ statusCode: 429 });
    await limit(replacement);
    await limit(platform);
    const events: ApplicationAuthAuditEvent[] = [];
    const audit = new ApplicationAuthAuditService(secrets, consoleLogger, {
      async assertReady() {},
      async append(event) {
        if (event.phase === "result") {
          events.push(event);
        }
      },
    });
    for (const realm of realms) {
      const attempt = await audit.begin(realm, 1, { action: "sign_in", channel: "headless" });
      await attempt.run(() =>
        audit.record({
          realm,
          secretKeyVersion: 1,
          action: "sign_in",
          actorId: "private-id",
          outcome: "success",
          reasonCategory: "success",
          channel: "headless",
          requestId: "req",
        }),
      );
      await attempt.finish(200);
    }
    expect(events[0]).toMatchObject({
      realmId: platform.id,
      category: "platform_auth_security",
      actorType: "platform_user",
    });
    expect(events[0]).not.toHaveProperty("organizationId");
    expect(events[0]).not.toHaveProperty("applicationId");
    expect(events[1]).toMatchObject({
      realmId: app.id,
      category: "application_auth_security",
      organizationId: app.organizationId,
      applicationId: app.applicationId,
    });
    expect(new Set(events.map((e) => e.actorId)).size).toBe(3);
    expect(JSON.stringify(events)).not.toContain("private-id");
  });
});
