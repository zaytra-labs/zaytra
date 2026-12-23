import { randomUUID, sign } from "node:crypto";
import type { APIRequestContext } from "@playwright/test";
import { encodeAdminContext } from "@zaytra/request-context";
import { expect } from "./api.js";

interface Selection {
  token: string;
  organizationId: string;
  project: { name: string };
}

/** Claims that the gateway would sign for this caller and this selection. */
export async function adminContextClaims(
  request: APIRequestContext,
  endpoints: { iam: string; resolverToken: string },
  { token, organizationId, project }: Selection,
) {
  const response = await request.post(`${endpoints.iam}/internal/admin-context/resolve`, {
    headers: { authorization: `Bearer ${endpoints.resolverToken}` },
    data: {
      accessToken: token,
      organizationId,
      projectName: project.name,
      requestId: randomUUID(),
    },
  });
  expect(response.status()).toBe(200);
  const { result, catalogFingerprint } = await response.json();
  const iat = Math.floor(Date.now() / 1000);
  return {
    ...encodeAdminContext(result),
    catalogFingerprint,
    iss: "zaytra-admin-gateway",
    aud: "zaytra-admin-subgraphs",
    jti: randomUUID(),
    iat,
    exp: iat + 60,
    tokenUse: "admin_context",
  };
}

/** Signs the claims with the disposable key that the test stand generates for its gateway. */
export function signAdminContext(claims: object) {
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const header = {
    alg: "EdDSA",
    typ: "zaytra-admin-context+jwt",
    kid: process.env.ADMIN_CONTEXT_ACTIVE_KID,
  };
  const input = `${encode(header)}.${encode(claims)}`;
  const signature = sign(null, Buffer.from(input), process.env.ADMIN_CONTEXT_PRIVATE_KEY!);
  return `${input}.${signature.toString("base64url")}`;
}
