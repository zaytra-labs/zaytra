/** Non-secret authorization binding for IAM account commands. No bearer is forwarded. */
export interface AdminGrant {
  readonly id: string;
  readonly scopes: readonly string[];
  /** Earliest access token, grant or session expiration in Unix milliseconds. */
  readonly expiresAt: number;
  /** IAM identifies which deadline limits dispatch of this request. */
  readonly expirySource: "token" | "session" | "grant";
}

export function parseAdminGrant(value: unknown): AdminGrant {
  if (
    !isRecord(value) ||
    typeof value.id !== "string" ||
    !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/u.test(value.id) ||
    typeof value.expiresAt !== "number" ||
    !Number.isSafeInteger(value.expiresAt) ||
    value.expiresAt <= 0 ||
    (value.expirySource !== "token" &&
      value.expirySource !== "session" &&
      value.expirySource !== "grant") ||
    (value.expirySource === "token" && value.expiresAt % 1_000 !== 0) ||
    !Array.isArray(value.scopes) ||
    !value.scopes.length ||
    value.scopes.length > 32 ||
    value.scopes.some((item) => typeof item !== "string" || !/^[a-z_.]{1,128}$/u.test(item)) ||
    new Set(value.scopes).size !== value.scopes.length
  ) {
    throw new Error("Invalid admin context grant");
  }
  return Object.freeze({
    id: value.id,
    scopes: Object.freeze([...value.scopes]),
    expiresAt: value.expiresAt,
    expirySource: value.expirySource,
  });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
