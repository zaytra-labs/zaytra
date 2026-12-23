import { createHash } from "node:crypto";
import type { WorkflowAuthorizationContext } from "@zaytra/service-runtime";

export type OperatorContext = Extract<WorkflowAuthorizationContext, { kind: "operator" }> & {
  readonly aud: "urn:zaytra:ops";
  readonly instanceId: string;
  readonly service: string;
  readonly role: string;
  readonly capabilities: readonly string[];
  readonly requestHash: string;
  /** IAM saw a recent sign-in at admission. A read that discloses protected data requires it. */
  readonly freshSignIn?: boolean;
  readonly expiresAt: number;
};
export const OPERATOR_CONTEXT_HEADER = "x-zaytra-operator-context";

export function opsRequestHash(body: unknown) {
  const serialized = JSON.stringify(body, (_key, value) =>
    value && typeof value === "object" && !Array.isArray(value)
      ? Object.fromEntries(
          Object.keys(value)
            .sort()
            .map((key) => [key, value[key]]),
        )
      : value,
  );
  if (!serialized) {
    throw new Error("Invalid Ops request body");
  }
  return createHash("sha256").update(serialized).digest("hex");
}

/** Verification is online even for an unexpired signature. IAM resolves the proof on behalf of the receiving service. */
export async function requireOperatorContext(
  token: unknown,
  service: string,
  body: unknown,
  verify: (input: { token: string; requestHash: string }) => Promise<OperatorContext | null>,
) {
  if (typeof token !== "string" || !token || token.length > 12000) {
    throw new Error("OPERATOR_ACCESS_DENIED");
  }
  const requestHash = opsRequestHash(body);
  const claims = await verify({ token, requestHash });
  if (
    !claims ||
    claims.aud !== "urn:zaytra:ops" ||
    claims.service !== service ||
    claims.requestHash !== requestHash ||
    claims.kind !== "operator" ||
    claims.mode !== "OPERATOR" ||
    !claims.subject ||
    !claims.sessionId ||
    !claims.grant?.id ||
    !claims.grant.scopes.length ||
    !claims.instanceId ||
    !claims.role ||
    !claims.capabilities?.length ||
    !(claims.roleEpoch > 0) ||
    !Number.isSafeInteger(claims.grant.expiresAt) ||
    !Number.isSafeInteger(claims.expiresAt) ||
    !(claims.expiresAt > Date.now()) ||
    claims.expiresAt > claims.grant.expiresAt ||
    (claims.target && !claims.target.organizationId)
  ) {
    throw new Error("OPERATOR_ACCESS_DENIED");
  }
  return Object.freeze(claims);
}
