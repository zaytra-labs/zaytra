/**
 * Session timings shared by the application Better Auth realm, the hosted UI
 * and the headless API.
 */

/** Account connections need a session this recent; Better Auth `freshAge`. */
export const APPLICATION_SESSION_FRESH_AGE_SECONDS = 10 * 60;

/** Lifetime of a password reset token, and of the headless link that carries it. */
export const APPLICATION_PASSWORD_RESET_TOKEN_TTL_SECONDS = 60 * 60;

/** Lifetime of an email verification token, and of the headless link that carries it. */
export const APPLICATION_EMAIL_VERIFICATION_TOKEN_TTL_SECONDS = 60 * 60;

/** Clock skew tolerated for a session created "in the future". */
const SESSION_CLOCK_SKEW_MS = 60_000;

export function isFreshApplicationSession(createdAt: Date): boolean {
  const age = Date.now() - new Date(createdAt).getTime();
  return age >= -SESSION_CLOCK_SKEW_MS && age < APPLICATION_SESSION_FRESH_AGE_SECONDS * 1_000;
}
