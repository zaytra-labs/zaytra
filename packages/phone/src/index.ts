import { parsePhoneNumberFromString } from "libphonenumber-js/max";

/** Syntactic E.164: a plus sign and up to 15 digits without a leading zero. */
export const E164_PATTERN = /^\+[1-9]\d{6,14}$/;

export interface E164Phone {
  /** Canonical E.164 form. */
  readonly e164: string;
  /** ISO 3166-1 alpha-2 country of the number when the numbering plan identifies one. */
  readonly country: string | null;
}

/**
 * Accepts only a number already in E.164 form and checks it against the numbering plan of its
 * country. National formats are a client concern: the caller builds E.164 from the user's country
 * and input before calling the API.
 */
export function parseE164Phone(value: string): E164Phone | null {
  if (typeof value !== "string") {
    return null;
  }
  const candidate = value.trim();
  if (!E164_PATTERN.test(candidate)) {
    return null;
  }
  const parsed = parsePhoneNumberFromString(candidate);
  if (!parsed || !parsed.isValid() || parsed.number !== candidate) {
    return null;
  }
  return Object.freeze({ e164: parsed.number, country: parsed.country ?? null });
}
