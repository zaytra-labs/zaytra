import { compactVerify, importJWK, type JWTPayload } from "jose";
import { z } from "zod";
import type { ApplicationTokenValidationRepository } from "../repositories/ApplicationTokenValidationRepository.js";
import type { AuthRealm } from "./AuthScope.js";

export const MAX_TOKEN_BYTES = 16 * 1024;
const utf8 = new TextDecoder("utf-8", { fatal: true });
const nonEmpty = z
  .string()
  .min(1)
  .max(512)
  .refine((value) => !/\s/u.test(value) && !value.includes("\0"));
export const accessClaims = z.object({
  sub: nonEmpty,
  sid: nonEmpty,
  client_id: nonEmpty,
  azp: nonEmpty,
  token_family_id: z.string().uuid(),
  scope: z.string().min(1),
  iat: z.number().int().positive(),
  nbf: z.number().int().nonnegative().optional(),
  exp: z.number().int().positive(),
  iss: nonEmpty,
  aud: nonEmpty,
  actor_type: z.enum(["application_user", "platform_user"]),
  application_id: z.string().uuid().optional(),
});

export async function verifyRealmJwt(
  repository: Pick<ApplicationTokenValidationRepository, "findSigningKey">,
  realm: AuthRealm,
  token: string,
  type: "access" | "id",
): Promise<JWTPayload | null> {
  if (!token || token.length > MAX_TOKEN_BYTES) {
    return null;
  }
  const parts = token.split(".");
  if (parts.length !== 3 || !parts.every((part) => /^[A-Za-z0-9_-]+$/u.test(part))) {
    return null;
  }
  let kid: string;
  try {
    const header = JSON.parse(utf8.decode(Buffer.from(parts[0]!, "base64url")));
    if (
      header?.alg !== "EdDSA" ||
      typeof header.kid !== "string" ||
      !header.kid ||
      header.kid.length > 512 ||
      header.kid.includes("\x00") ||
      (type === "access" ? header.typ !== "at+jwt" : header.typ === "at+jwt")
    ) {
      return null;
    }
    kid = header.kid;
  } catch {
    return null;
  }
  const row = await repository.findSigningKey(realm, kid);
  if (!row) {
    return null;
  }
  const key = await importJWK(JSON.parse(row.publicKey), "EdDSA");
  try {
    const verified = await compactVerify(token, key, { algorithms: ["EdDSA"] });
    return JSON.parse(utf8.decode(verified.payload)) as JWTPayload;
  } catch {
    return null;
  }
}
