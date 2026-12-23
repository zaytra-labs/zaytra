import { createHash } from "node:crypto";
import type { StoreTokenType } from "@better-auth/oauth-provider";

// Keep the provider's existing storage format for both codes and tokens.
export function tokenKey(value: string, _type: StoreTokenType) {
  return createHash("sha256").update(value).digest("base64url");
}
