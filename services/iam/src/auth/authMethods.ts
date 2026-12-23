import { CREDENTIAL_PASSWORD_POLICY, PLATFORM_PASSWORD_POLICY } from "@zaytra/admin-contract";
import { z } from "zod";
import type { AuthRealm } from "./AuthScope.js";
import type { ApplicationAuthMutableConfiguration } from "./applicationAuthConfiguration.js";
import {
  getApplicationSocialProviderDefinition,
  type ApplicationAuthProviderName,
} from "./applicationSocialProviders.js";

const APPLICATION_PASSWORD_POLICY = Object.freeze({ minLength: 10, maxLength: 128 });
export const OTP = Object.freeze({ otpLength: 6, expiresIn: 5 * 60, allowedAttempts: 3 });
export const AUTH_FORM = Object.freeze({
  emailMaxLength: 320,
  nameMaxLength: 80,
  phoneMaxLength: 16,
  phonePattern: String.raw`\+[1-9][0-9]{6,14}`,
  otpPattern: `[0-9]{${OTP.otpLength}}`,
});
export const emailAddress = z.string().trim().toLowerCase().email().max(AUTH_FORM.emailMaxLength);
export const phoneNumber = z
  .string()
  .trim()
  .regex(new RegExp(`^${AUTH_FORM.phonePattern}$`, "u"));
export const otpCode = z.string().regex(new RegExp(`^${AUTH_FORM.otpPattern}$`, "u"));
export { CREDENTIAL_PASSWORD_POLICY };
export const credentialPassword = passwordField(CREDENTIAL_PASSWORD_POLICY);

export function passwordField(policy: { minLength: number; maxLength: number }) {
  return z.string().min(policy.minLength).max(policy.maxLength);
}

interface DeliveryCapabilities {
  verification: boolean;
  reset: boolean;
  emailOtp: boolean;
  sms: boolean;
}

type MethodSettings = Pick<
  ApplicationAuthMutableConfiguration,
  | "registrationMode"
  | "emailVerificationRequired"
  | "passwordSignInEnabled"
  | "passwordSignUpEnabled"
  | "passwordResetEnabled"
  | "emailOtpSignInEnabled"
  | "emailOtpSignUpEnabled"
  | "phoneOtpSignInEnabled"
  | "phoneOtpSignUpEnabled"
>;

/** The public method descriptors are also the execution policy for the provider and both channels. */
export function authMethodPolicy(
  kind: AuthRealm["kind"],
  settings: MethodSettings,
  delivery: DeliveryCapabilities,
  providers: readonly { provider: ApplicationAuthProviderName; enabled: boolean }[],
  requireMfa = false,
) {
  const mandatory = kind === "platform" && requireMfa;
  const registration = settings.registrationMode === "open";
  const required = settings.emailVerificationRequired;
  const passwordAvailable = !required || delivery.verification;
  const password = Object.freeze({
    // Already verified users need no mail. The provider and session writer still
    // require a verified address when the application policy requires one.
    signIn: settings.passwordSignInEnabled && (kind === "application" || passwordAvailable),
    signUp: passwordAvailable && registration && settings.passwordSignUpEnabled,
    reset: delivery.reset && settings.passwordResetEnabled,
    ...(kind === "platform" ? PLATFORM_PASSWORD_POLICY : APPLICATION_PASSWORD_POLICY),
  });
  const emailEnabled = !mandatory && delivery.emailOtp && settings.emailOtpSignInEnabled;
  // Platform profiles need an email. No platform SMS transport has been approved.
  const phoneEnabled = kind === "application" && delivery.sms && settings.phoneOtpSignInEnabled;
  const codeMethod = (signIn: boolean, signUp: boolean) =>
    Object.freeze({ signIn, signUp: signIn && registration && signUp, codeLength: OTP.otpLength });
  if (new Set(providers.map(({ provider }) => provider)).size !== providers.length) {
    throw new Error("Duplicate social provider");
  }
  const social = providers
    .filter((p) => !mandatory && p.enabled)
    .map(({ provider }) => {
      const verified =
        getApplicationSocialProviderDefinition(provider).emailContract === "verified_required";
      return Object.freeze({
        provider,
        signUp: registration && (!required || verified || delivery.verification),
      });
    });
  return Object.freeze({
    kind,
    requireMfa: mandatory,
    methods: Object.freeze({
      password,
      emailOtp: codeMethod(emailEnabled, settings.emailOtpSignUpEnabled),
      phoneOtp: codeMethod(phoneEnabled, settings.phoneOtpSignUpEnabled),
      social: Object.freeze(social),
    }),
    requireFirstName: kind === "application",
    emailVerificationRequired: required,
    emailVerificationEnabled:
      required &&
      delivery.verification &&
      (password.signIn || password.signUp || social.length > 0),
    emailVerificationMethod: "link" as const,
  });
}

export type AuthMethodPolicy = ReturnType<typeof authMethodPolicy>;

/** Account-backed methods that can still authenticate after a social connection is removed. */
export function signInProviders({ methods }: AuthMethodPolicy): ReadonlySet<string> {
  const providers = new Set<string>(methods.social.map(({ provider }) => provider));
  if (methods.password.signIn) {
    providers.add("credential");
  }
  return providers;
}

const profileName = z.string().trim().min(1).max(AUTH_FORM.nameMaxLength);

/** A transport may add its own navigation fields only outside this payload. */
export function authStepSchema(policy: AuthMethodPolicy) {
  const newPassword = passwordField(policy.methods.password);
  return z.discriminatedUnion("kind", [
    z
      .object({
        kind: z.literal("two-factor/verify"),
        method: z.enum(["totp", "backup"]),
        code: z.string().trim().min(1).max(64),
      })
      .strict()
      .refine(({ method, code }) => method === "backup" || /^[0-9]{6}$/u.test(code)),
    z
      .object({
        kind: z.literal("password/sign-in"),
        email: emailAddress,
        password: credentialPassword,
      })
      .strict(),
    z
      .object({
        kind: z.literal("password/sign-up"),
        email: emailAddress,
        password: newPassword,
        firstName: policy.requireFirstName ? profileName : profileName.optional(),
        lastName: profileName.optional(),
      })
      .strict(),
    z.object({ kind: z.literal("email-otp/send"), email: emailAddress }).strict(),
    z.object({ kind: z.literal("email-otp/verify"), email: emailAddress, otp: otpCode }).strict(),
    z.object({ kind: z.literal("phone-otp/send"), phoneNumber }).strict(),
    z.object({ kind: z.literal("phone-otp/verify"), phoneNumber, code: otpCode }).strict(),
    z.object({ kind: z.literal("password/forgot"), email: emailAddress }).strict(),
    z.object({ kind: z.literal("email-verification/resend"), email: emailAddress }).strict(),
    z
      .object({
        kind: z.literal("password/reset"),
        token: z.string().min(16).max(2048),
        password: newPassword,
      })
      .strict(),
  ]);
}

export type AuthStep = z.infer<ReturnType<typeof authStepSchema>>;

export function isAuthStepEnabled(policy: AuthMethodPolicy, step: AuthStep["kind"]): boolean {
  const { password, emailOtp, phoneOtp } = policy.methods;
  switch (step) {
    case "two-factor/verify":
      return policy.kind === "platform" && password.signIn;
    case "password/sign-in":
      return password.signIn;
    case "password/sign-up":
      return password.signUp;
    case "email-otp/send":
    case "email-otp/verify":
      return emailOtp.signIn;
    case "phone-otp/send":
    case "phone-otp/verify":
      return phoneOtp.signIn;
    case "password/forgot":
    case "password/reset":
      return password.reset;
    case "email-verification/resend":
      return policy.emailVerificationEnabled;
  }
}
