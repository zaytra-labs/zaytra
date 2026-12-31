import { fromEpochMilliseconds } from "@zaytra/drizzle-query";
/** Each step gets ten minutes, subject to the original headless deadline. */
export const AUTHORIZATION_CONTEXT_TTL_SECONDS = 10 * 60;
export const HEADLESS_TRANSACTION_MAX_LIFETIME_SECONDS = 30 * 60;
/** Better Auth expires a signing key at rotation. Validators accept its public part during grace. */
export const SIGNING_KEY_ROTATION_SECONDS = 30 * 24 * 60 * 60;
export const SIGNING_KEY_GRACE_SECONDS = 7 * 24 * 60 * 60;
/** Account connections need a session this recent; Better Auth `freshAge`. */
export const APPLICATION_SESSION_FRESH_AGE_SECONDS = 10 * 60;

/** Lifetime of a password reset token, and of the headless link that carries it. */
export const APPLICATION_PASSWORD_RESET_TOKEN_TTL_SECONDS = 60 * 60;

/** Lifetime of an email verification token, and of the headless link that carries it. */
export const APPLICATION_EMAIL_VERIFICATION_TOKEN_TTL_SECONDS = 60 * 60;

/** Clock skew tolerated for a session created "in the future". */
const SESSION_CLOCK_SKEW_MS = 60_000;

export function isFreshApplicationSession(createdAt: string): boolean {
  const now = Date.now();
  return (
    createdAt <= fromEpochMilliseconds(now + SESSION_CLOCK_SKEW_MS) &&
    createdAt > fromEpochMilliseconds(now - APPLICATION_SESSION_FRESH_AGE_SECONDS * 1_000)
  );
}
